

import { DatabaseSync } from "node:sqlite";

class Frag {
  constructor(parts) {
    this.parts = parts;
  }
}

class Raw {
  constructor(text) {
    this.text = text;
  }
}

class Param {
  constructor(value) {
    this.value = value;
  }
}

export function sql(strings, ...values) {
  const parts = [];
  strings.forEach((chunk, index) => {
    parts.push(chunk);
    if (index < values.length) {
      const value = values[index];
      if (value instanceof Frag) parts.push(value);
      else if (value instanceof Raw) parts.push(value);
      else parts.push(new Param(value));
    }
  });
  return new Frag(parts);
}

export function raw(text) {
  return new Raw(text);
}

sql.raw = raw;

function compile(fragment, params) {
  let text = "";
  const values = [];
  const walk = (part) => {
    if (typeof part === "string") {
      text += part;
      return;
    }
    if (part instanceof Raw) {
      text += part.text;
      return;
    }
    if (part instanceof Param) {
      text += "?";
      values.push(part.value);
      return;
    }
    if (part instanceof Frag) {
      part.parts.forEach(walk);
      return;
    }
    if (part && part.__param !== undefined) {
      text += "?";
      values.push(part.__param);
      return;
    }
    text += String(part);
  };
  walk(fragment);
  return { text, values, params };
}

function namedToPositional(text, params = {}) {
  const names = Object.keys(params);
  if (names.length === 0) return { text, values: [] };
  const values = [];
  const rewritten = text.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, (match, name) => {
    const value = name in params ? params[name] : params[`:${name}`];
    if (value === undefined) return match;
    values.push(value);
    return "?";
  });
  return { text: rewritten, values };
}

const state = {
  database: null,
  lastInsertRowid: 0,
};

export function useDatabase(database) {
  state.database = database;
}

export function createMemoryDatabase() {
  return new DatabaseSync(":memory:");
}

function requireDatabase() {
  if (!state.database) {
    throw new Error("mock database is not ready: call useDatabase() first");
  }
  return state.database;
}

export const db = {
  async run(text, params = {}) {
    const database = requireDatabase();
    if (text instanceof Frag) {
      const compiled = compile(text, params);
      const statement = database.prepare(compiled.text);
      const result = statement.run(...compiled.values);
      state.lastInsertRowid = Number(result.lastInsertRowid ?? 0);
      return {
        rowsAffected: Number(result.changes ?? 0),
        lastInsertRowid: state.lastInsertRowid,
        rows: [],
      };
    }
    const rewritten = namedToPositional(String(text), params);
    const statement = database.prepare(rewritten.text);
    const result = statement.run(...rewritten.values);
    state.lastInsertRowid = Number(result.lastInsertRowid ?? 0);
    return {
      rowsAffected: Number(result.changes ?? 0),
      lastInsertRowid: state.lastInsertRowid,
      rows: [],
    };
  },

  async all(text, params = {}) {
    const database = requireDatabase();
    const compiled = text instanceof Frag ? compile(text, params) : namedToPositional(String(text), params);
    const statement = database.prepare(compiled.text);
    return statement.all(...compiled.values);
  },

  async get(text, params = {}) {
    const rows = await db.all(text, params);
    return rows.length > 0 ? rows[0] : null;
  },

  async values(text, params = {}) {
    const rows = await db.all(text, params);
    return rows.map((row) => Object.values(row));
  },
};


class Column {
  constructor(name, type, options = {}) {
    this.name = name;
    this.type = type;
    this.options = options;
    this.isNotNull = false;
    this.primary = false;
    this.isUnique = false;
    this.defaultValue = null;
    this.hasDefault = false;
  }

  notNull() {
    this.isNotNull = true;
    return this;
  }

  primaryKey(options = {}) {
    this.primary = true;
    this.options.primaryKey = options;
    return this;
  }

  unique() {
    this.isUnique = true;
    return this;
  }

  default(value) {
    this.hasDefault = true;
    this.defaultValue = value;
    return this;
  }

  generatedAlwaysAs() {
    return this;
  }

  deprecated() {
    return this;
  }
}

class Table {
  constructor(name, columns, extras) {
    this.name = name;
    this.columns = columns;
    this.extras = extras ? extras(columns) : {};
    this.isDeprecated = false;
  }

  deprecated() {
    this.isDeprecated = true;
    return this;
  }
}

export function table(name, columns, extras) {
  return new Table(name, columns, extras);
}

export function integer(name, options = {}) {
  return new Column(name, "INTEGER", options);
}

export function text(name, options = {}) {
  return new Column(name, "TEXT", options);
}

export function real(name, options = {}) {
  return new Column(name, "REAL", options);
}

export function boolean(name, options = {}) {
  return new Column(name, "INTEGER", { ...options, mode: "boolean" });
}

export function json(name, options = {}) {
  return new Column(name, "TEXT", { ...options, mode: "json" });
}

class IndexBuilder {
  constructor(kind, name) {
    this.kind = kind;
    this.name = name;
    this.columns = [];
  }

  on(...columns) {
    this.columns = columns;
    return this;
  }

  where() {
    return this;
  }
}

export function index(name, _definition) {
  return new IndexBuilder("index", name);
}

export function unique(name, _definition) {
  return new IndexBuilder("unique", name);
}

function sqlType(column) {
  switch (column.type) {
    case "INTEGER":
      return "INTEGER";
    case "REAL":
      return "REAL";
    default:
      return "TEXT";
  }
}

function defaultLiteral(column) {
  const value = column.defaultValue;
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "1" : "0";
  return `'${String(value).replace(/'/g, "''")}'`;
}

// Deprecated tables are skipped because fresh databases do not include them
export function applySchema(database, schemaModule) {
  for (const exported of Object.values(schemaModule)) {
    if (!(exported instanceof Table)) continue;
    if (exported.isDeprecated) continue;
    const definitions = Object.values(exported.columns).map((column) => {
      const parts = [`"${column.name}"`, sqlType(column)];
      if (column.primary) parts.push("PRIMARY KEY");
      if (column.isUnique && !column.primary) parts.push("UNIQUE");
      if (column.isNotNull) parts.push("NOT NULL");
      const literal = defaultLiteral(column);
      if (literal !== null) parts.push(`DEFAULT ${literal}`);
      return parts.join(" ");
    });
    database.exec(`CREATE TABLE IF NOT EXISTS ${exported.name} (${definitions.join(", ")});`);
    for (const extra of Object.values(exported.extras ?? {})) {
      if (!(extra instanceof IndexBuilder)) continue;
      const names = extra.columns
        .map((column) => (column && column.name ? column.name : String(column)))
        .filter(Boolean);
      if (names.length === 0) continue;
      const unique = extra.kind === "unique" ? "UNIQUE " : "";
      database.exec(
        `CREATE ${unique}INDEX IF NOT EXISTS ${extra.name} ON ${exported.name} ` +
          `(${names.map((name) => `"${name}"`).join(", ")});`,
      );
    }
  }
}
