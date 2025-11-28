import { invokeAsync } from "../index.mjs";

export const favourites = async (event) => {
  console.log("Fav Event: ", typeof event, event);
  const path = event.path;
  const method = event.httpMethod;
  const queryParams = event.queryStringParameters || {};
  const { requestContext, body } = event;
  const { authorizer, stage } = requestContext;

  const { userId, role } = authorizer;

  if (method === "POST") {
    const parsedBody = JSON.parse(body || {});

    const query = `
          INSERT INTO user_favourites (
            rider_id, place_id, description, secondary_text, name, latitude, longitude
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7)
          RETURNING id, rider_id, place_id, description, secondary_text, name, latitude, longitude;
        `;

    const params = [
      userId,
      parsedBody?.placeId,
      parsedBody?.description,
      parsedBody?.secondaryText,
      parsedBody?.name,
      parsedBody?.latitude,
      parsedBody?.longitude,
    ];

    const result = await invokeAsync("DataAccessService", {
      source: "postgres",
      query,
      params,
      options: { returning: true },
      action: "save",
    });

    if (result.$metadata.httpStatusCode === 200) {
      const cacheResponse = JSON.parse(
        new TextDecoder().decode(result.Payload)
      );
      console.log("Response from postgres lambda:", cacheResponse);
      if (cacheResponse.statusCode === 200 && cacheResponse.body) {
        const rows = JSON.parse(cacheResponse.body).rows;

        return {
          statusCode: 200,
          body: JSON.stringify({
            data: rows[0],
            message: "Added to favourite",
          }),
        };
      }
    }
  } else if (method === "DELETE") {
    const { id } = queryParams;
    const query = `
          DELETE FROM user_favourites WHERE id = $1 
        `;

    const params = [id];

    const result = await invokeAsync("DataAccessService", {
      source: "postgres",
      query,
      params,
      action: "delete",
    });

    if (result.$metadata.httpStatusCode === 200) {
      const cacheResponse = JSON.parse(
        new TextDecoder().decode(result.Payload)
      );
      console.log("Response from postgres lambda:", cacheResponse);
      if (cacheResponse.statusCode === 200 && cacheResponse.body) {
        const rows = JSON.parse(cacheResponse.body).rows;
        console.log("rows: ", rows);

        return {
          statusCode: 200,
          body: JSON.stringify({
            message: "Deleted the favourite place",
          }),
        };
      }

      return {
        statusCode: 200,
        body: JSON.stringify({
          message: "Invalid favourite place id",
        }),
      };
    }
  } else if (method === "GET") {
    const query = `
          SELECT  id, rider_id, place_id, description, secondary_text "secondaryText", name, created_at FROM user_favourites WHERE rider_id = $1 order by created_at desc 
        `;

    const params = [userId];

    const result = await invokeAsync("DataAccessService", {
      source: "postgres",
      query,
      params,
      options: { returning: true },
      action: "get",
    });

    if (result.$metadata.httpStatusCode === 200) {
      const cacheResponse = JSON.parse(
        new TextDecoder().decode(result.Payload)
      );
      console.log("Response from postgres lambda:", cacheResponse);
      if (cacheResponse.statusCode === 200 && cacheResponse.body) {
        const rows = JSON.parse(cacheResponse.body).rows;

        return {
          statusCode: 200,
          body: JSON.stringify({
            data: rows,
            message: "Retrieved all favourite places",
          }),
        };
      }

      return {
        statusCode: 200,
        body: JSON.stringify({
          message: "No favourite places found",
        }),
      };
    }
  }

  const response = {
    statusCode: 200,
    body: JSON.stringify("Hello from Lambda!"),
  };
  return response;
};
