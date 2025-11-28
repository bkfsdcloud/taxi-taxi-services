import { handleRedis } from "./redis.mjs";
import { handlePostgres } from "./pg.mjs";

export const handler = async (event) => {
  console.log("DataAccessService Event:", JSON.stringify(event, null, 2));

  const {
    source,
    action,
    key,
    value,
    options,
    query,
    params = [],
    body,
  } = event || {};

  if (!source) {
    return { statusCode: 400, body: "Missing source (redis | postgres)" };
  }

  try {
    let response;

    switch (source.toLowerCase()) {
      case "redis":
        response = await handleRedis({ action, key, value, options, body });
        break;

      case "postgres":
        response = await handlePostgres({ action, query, params });
        break;

      default:
        throw new Error(`Invalid source: ${source}`);
    }

    return response;
  } catch (err) {
    console.error("❌ DataAccessService Error:", err);
    return { statusCode: 500, body: JSON.stringify({ error: err.message }) };
  }
};
