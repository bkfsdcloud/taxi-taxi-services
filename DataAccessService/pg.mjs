import { Client } from "pg";
export async function handlePostgres({ action, query, params }) {
  const client = new Client({
    host: process.env.PG_HOST,
    port: process.env.PG_PORT,
    user: process.env.PG_USER,
    password: process.env.PG_PASS,
    database: process.env.PG_NAME,
  });

  console.log("Status: Connecting");
  await client.connect();
  console.log("Status: Connected");

  try {
    if (!query) throw new Error("Missing SQL query");

    switch (action) {
      case "multi": {
        const result = await runTransactionWithResults(query, client);
        console.log("Postgres Query Result for multi:", result);
        return {
          statusCode: 200,
          body: { result },
        };
      }
      default: {
        console.log("query", query, " params ", params);
        const res = await client.query(query, params || []);
        console.log("Postgres Query Result:", res.rows);
        const rows = res.rows;
        return {
          statusCode: 200,
          body: JSON.stringify({ rows }),
        };
      }
    }
  } finally {
    await client.end();
  }
}

async function runTransactionWithResults(queries = [], client) {
  const results = [];
  try {
    await client.query("BEGIN");

    for (const { query, params } of queries) {
      console.log("query: ", query, " params : ", params);
      const res = await client.query(query, params);
      results.push(res);
    }

    await client.query("COMMIT");
    return results;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}
