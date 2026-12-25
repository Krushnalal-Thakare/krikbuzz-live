
const Database = require("better-sqlite3");

const db = new Database("krikbuzz.db");

db.prepare("DELETE FROM balls WHERE match_id = ?").run("demo");
db.prepare("DELETE FROM predictions WHERE match_id = ?").run("demo");

db.close();

console.log("Demo scoreboard reset to 0/0!");
