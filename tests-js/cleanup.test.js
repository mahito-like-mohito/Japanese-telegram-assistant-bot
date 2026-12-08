
import test from "node:test";
import assert from "node:assert/strict";

import { applySchema, createMemoryDatabase, useDatabase } from "sdk/db";

import * as schema from "../tgcloud/schema.js";
import { getSetting, resetSettingsCache, setSetting, syncCursorKey, writeSyncCursor } from "../tgcloud/lib/config.js";
import { selectAll, sql } from "../tgcloud/lib/db.js";
import { getOrCreateUser } from "../tgcloud/lib/users.js";
import { deleteGroup, getOrCreateGroup } from "../tgcloud/lib/repo/groups.js";
import { createAssignment } from "../tgcloud/lib/repo/assignments.js";
import { createSubmission } from "../tgcloud/lib/repo/submissions.js";
import diagnosticsEndpoint, { RESET_CONFIRMATION, RESET_DATA_TABLES } from "../tgcloud/endpoints/diagnostics.js";

const cleanupEndpoint = (input, ctx) => diagnosticsEndpoint({ action: "cleanup", ...input }, ctx);
const resetEndpoint = (input, ctx) =>
  diagnosticsEndpoint({ action: "reset_test_data", ...input }, ctx);

function freshDatabase() {
  const database = createMemoryDatabase();
  applySchema(database, schema);
  useDatabase(database);
  resetSettingsCache();
  return database;
}

async function seedAdmin() {
  const admin = await getOrCreateUser(100, "admin");
  await setSetting("admin_ids", String(admin.telegram_id));
  return admin;
}

test("deleting a group removes its sync cursor", async () => {
  freshDatabase();
  await seedAdmin();
  const group = await getOrCreateGroup(-500, "کلاس");
  await writeSyncCursor(group.id, 42);

  await deleteGroup(group.id);

  assert.equal(await getSetting(syncCursorKey(group.id)), null);
});

test("the cleanup endpoint removes the cursor of a group that is gone", async () => {
  freshDatabase();
  const admin = await seedAdmin();
  await setSetting(syncCursorKey(7), "12");

  const result = await cleanupEndpoint({}, { initData: { user: { id: admin.telegram_id } } });

  assert.deepEqual(result.removed, [syncCursorKey(7)]);
  assert.deepEqual(result.remaining.includes(syncCursorKey(7)), false);
});

test("the cursor of a live group stays untouched", async () => {
  freshDatabase();
  const admin = await seedAdmin();
  const group = await getOrCreateGroup(-500, "کلاس");
  await writeSyncCursor(group.id, 42);

  const result = await cleanupEndpoint({}, { initData: { user: { id: admin.telegram_id } } });

  assert.deepEqual(result.removed, []);
  assert.ok(result.remaining.includes(syncCursorKey(group.id)));
});

test("an unknown key is removed by the cleanup", async () => {
  freshDatabase();
  const admin = await seedAdmin();
  await setSetting("diag_payload", "old");

  const result = await cleanupEndpoint({}, { initData: { user: { id: admin.telegram_id } } });

  assert.deepEqual(result.strays, ["diag_payload"]);
  assert.deepEqual(result.removed, ["diag_payload"]);
  assert.deepEqual(result.remaining.includes("diag_payload"), false);
});

test("the cleanup can report the unknown keys without removing them", async () => {
  freshDatabase();
  const admin = await seedAdmin();
  await setSetting("diag_payload", "old");

  const result = await cleanupEndpoint(
    { strays: false },
    { initData: { user: { id: admin.telegram_id } } },
  );

  assert.deepEqual(result.strays, ["diag_payload"]);
  assert.deepEqual(result.removed, []);
  assert.ok(result.remaining.includes("diag_payload"));
});

test("a live setting cannot be removed by name", async () => {
  freshDatabase();
  const admin = await seedAdmin();

  const result = await cleanupEndpoint(
    { remove_keys: ["admin_ids", "webapp_url", "tick_last_run", "retention_day"] },
    { initData: { user: { id: admin.telegram_id } } },
  );

  assert.deepEqual(result.removed, []);
  assert.deepEqual(result.skipped, ["admin_ids", "retention_day", "tick_last_run", "webapp_url"]);
  assert.ok(result.remaining.includes("admin_ids"));
});

test("the keys of the removed analytics are cleaned up", async () => {
  freshDatabase();
  const admin = await seedAdmin();
  await setSetting("analytics_day", "2026-06-06");
  await setSetting("analytics_cursor", "2026-06-06:7");

  const result = await cleanupEndpoint({}, { initData: { user: { id: admin.telegram_id } } });

  assert.deepEqual(result.removed, ["analytics_cursor", "analytics_day"]);
  assert.ok(result.remaining.includes("admin_ids"));
});

test("a user who is not an admin cannot clean up", async () => {
  freshDatabase();
  const student = await getOrCreateUser(200, "student");

  await assert.rejects(
    () => cleanupEndpoint({}, { initData: { user: { id: student.telegram_id } } }),
    /admin/i,
  );
});

test("the reset removes every test record and keeps only the global admin id", async () => {
  freshDatabase();
  const admin = await seedAdmin();
  await getOrCreateUser(200, "student", "Student");
  const group = await getOrCreateGroup(-500, "کلاس آزمایشی");
  const assignment = await createAssignment({
    groupId: group.id,
    title: "تکلیف آزمایشی",
    startsOn: "2026-01-01T00:00:00.000Z",
    endsOn: "2026-12-31T00:00:00.000Z",
    dueAt: "2026-12-31T00:00:00.000Z",
    createdBy: admin.id,
    fileId: "telegram-file-id",
    fileType: "document",
  });
  await createSubmission({
    assignmentId: assignment.id,
    userId: admin.id,
    submittedAt: "2026-01-02T00:00:00.000Z",
    fileId: "student-file-id",
    fileType: "photo",
  });
  await setSetting("gemini_api_key", "secret");
  await setSetting("gemini_model", "gemini-3.5-flash-lite");
  await setSetting("webapp_url", "https://app.example.test/");
  await setSetting("tick_last_run", "2026-01-01T00:00:00.000Z");
  await writeSyncCursor(group.id, 42);

  const result = await resetEndpoint(
    {
      confirm: RESET_CONFIRMATION,
      keep_telegram_id: admin.telegram_id,
    },
    { initData: { user: { id: admin.telegram_id } } },
  );

  assert.equal(result.ok, true);
  assert.equal(result.kept_admin_telegram_id, admin.telegram_id);
  assert.equal(result.deleted_rows.users, 1);
  assert.equal(result.deleted_rows.groups, 1);
  assert.equal(result.deleted_rows.assignments, 1);
  assert.equal(result.deleted_rows.submissions, 1);

  const users = await selectAll(sql`
    SELECT telegram_id, username, first_name, locale FROM users ORDER BY telegram_id
  `);
  assert.deepEqual(
    users.map((row) => ({ ...row })),
    [
      {
        telegram_id: admin.telegram_id,
        username: null,
        first_name: null,
        locale: null,
      },
    ],
  );

  const report = await diagnosticsEndpoint(
    {},
    { initData: { user: { id: admin.telegram_id } } },
  );
  for (const table of RESET_DATA_TABLES) {
    assert.equal(report.totals[table], 0, `${table} still has test rows`);
  }
  assert.equal(report.totals.users, 1);
  assert.equal(report.groups.length, 0);
  assert.equal(report.users[0].telegram_id, admin.telegram_id);

  assert.equal(await getSetting("admin_ids"), String(admin.telegram_id));
  assert.equal(await getSetting("gemini_api_key"), "secret");
  assert.equal(await getSetting("webapp_url"), "https://app.example.test/");
  assert.equal(await getSetting("tick_last_run"), null);
  assert.equal(await getSetting(syncCursorKey(group.id)), null);
});

test("the reset needs the exact confirmation and the only global admin id", async () => {
  freshDatabase();
  const admin = await seedAdmin();
  const ctx = { initData: { user: { id: admin.telegram_id } } };

  await assert.rejects(
    () => resetEndpoint({ keep_telegram_id: admin.telegram_id }, ctx),
    /confirm/i,
  );
  await assert.rejects(
    () =>
      resetEndpoint(
        { confirm: RESET_CONFIRMATION, keep_telegram_id: admin.telegram_id + 1 },
        ctx,
      ),
    /only configured global admin/i,
  );

  const users = await selectAll(sql`SELECT telegram_id FROM users`);
  assert.equal(users.length, 1);
  assert.equal(users[0].telegram_id, admin.telegram_id);
});
