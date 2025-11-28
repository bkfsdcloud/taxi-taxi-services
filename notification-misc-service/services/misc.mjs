import { invokeAsync, parseResponse } from "../index.mjs";

export const misc = async (event) => {
  console.log("Misc Event: ", typeof event, event);
  const path = event.path;
  const httpMethod = event.httpMethod;
  const queryParams = event.queryStringParameters || {};
  const { requestContext, body } = event;
  const { authorizer, stage } = requestContext;

  if (httpMethod === "GET") {
    const {} = JSON.parse(body || "{}");

    const queries = [
      {
        query: `SELECT  id, place_id, description, secondary_text "secondaryText", name, latitude, longitude FROM user_favourites WHERE rider_id = $1 order by created_at desc`,
        params: [authorizer?.userId],
      },
      {
        query: `SELECT id, reason, type FROM reasons WHERE type = $1 and reason_type = 'CANCEL' and is_active = true order by reason;`,
        params: [authorizer?.role === "DRIVER" ? "driver" : "user"],
      },
      {
        query: `SELECT id, message, type FROM rating_messages WHERE is_active = true order by message;`,
        params: [],
      },
      {
        query: `select id, reason from reasons where reason_type = 'REJECT' and is_active is true order by reason;`,
        params: [],
      },
    ];

    const result = await invokeAsync("DataAccessService", {
      source: "postgres",
      query: queries,
      action: "multi",
    });

    const parsedRideResponse = parseResponse(result, "object");

    console.log("Response from misc postgres call: ", parsedRideResponse);
    if (parsedRideResponse.statusCode === 200) {
      const dbResult = parsedRideResponse.body?.result;
      const messages = dbResult[2].rows;
      const result = {
        favourites: dbResult[0].rows,
        reasons: dbResult[1].rows,
        driver: messages.filter((msg) => msg.type === "driver"),
        user: messages.filter((msg) => msg.type === "user"),
        both: messages.filter((msg) => msg.type === "both"),
        rejectReasons: dbResult[3].rows,
      };
      return {
        statusCode: 200,
        body: JSON.stringify({
          data: result,
          message: "Successfully Retrieved all Configs",
        }),
      };
    }
  }

  return {
    statusCode: 200,
    body: JSON.stringify({
      message: "Path invalid in Misc service",
    }),
  };
};
