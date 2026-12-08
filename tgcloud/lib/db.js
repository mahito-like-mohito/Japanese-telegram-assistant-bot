// Values stay bound as parameters so user input never becomes SQL text

import { db } from "sdk";
import { sql } from "sdk/db";

export { sql };

export function col(name) {
  const parts = String(name).split(".").map((part) => `"${part}"`);
  return sql.raw(parts.join("."));
}

export function eq(name, value) {
  return sql`${col(name)} = ${value}`;
}

export function gte(name, value) {
  return sql`${col(name)} >= ${value}`;
}

export function lt(name, value) {
  return sql`${col(name)} < ${value}`;
}

export function and(...parts) {
  const kept = parts.filter(Boolean);
  if (kept.length === 0) return sql`1 = 1`;
  return sql`(${kept.reduce((acc, part) => sql`${acc} AND ${part}`)})`;
}

export function inArray(name, values) {
  if (!values || values.length === 0) return sql`1 = 0`;
  const list = values.map((value) => sql`${value}`);
  return sql`${col(name)} IN (${list.reduce((acc, item) => sql`${acc}, ${item}`)})`;
}

export async function selectAll(fragment) {
  return (await db.all(fragment)) ?? [];
}

export async function selectOne(fragment) {
  return (await db.get(fragment)) ?? null;
}

export async function selectValue(fragment) {
  const row = await selectOne(fragment);
  if (!row) return null;
  const keys = Object.keys(row);
  return keys.length > 0 ? row[keys[0]] : null;
}

export async function execute(text, params = {}) {
  return await db.run(text, params);
}

export async function insertRow(tableName, data) {
  const entries = Object.entries(data).filter(([, value]) => value !== undefined);
  if (entries.length === 0) throw new Error(`insert into ${tableName} without columns`);
  const columns = entries.map(([name]) => name);
  const placeholders = entries.map(([name]) => `:${name}`);
  const params = {};
  for (const [name, value] of entries) params[`:${name}`] = value;
  const result = await db.run(
    `INSERT INTO ${tableName} (${columns.join(", ")}) VALUES (${placeholders.join(", ")})`,
    params,
  );
  return result?.lastInsertRowid ?? 0;
}

export async function updateRow(tableName, data, whereText, params = {}) {
  const entries = Object.entries(data).filter(([, value]) => value !== undefined);
  if (entries.length === 0) return 0;
  const assignments = entries.map(([name]) => `${name} = :${name}`);
  const bound = { ...params };
  for (const [name, value] of entries) bound[`:${name}`] = value;
  const result = await db.run(
    `UPDATE ${tableName} SET ${assignments.join(", ")} WHERE ${whereText}`,
    bound,
  );
  return result?.rowsAffected ?? 0;
}

export async function deleteRows(tableName, whereText, params = {}) {
  const result = await db.run(`DELETE FROM ${tableName} WHERE ${whereText}`, params);
  return result?.rowsAffected ?? 0;
}
