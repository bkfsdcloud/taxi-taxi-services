import { invokeAsync, parseResponse } from "../index.mjs";

export const rating = async (event) => {
  console.log("Rating Event: ", typeof event, event);
  const httpMethod = event.httpMethod;
  const { requestContext, body } = event;
  const { authorizer } = requestContext;

  if (httpMethod === "POST") {
    const queries = [];
    const { rideId, rating, ratedId, feedback, messages } = JSON.parse(
      body || "{}"
    );

    if (authorizer?.role === "DRIVER") {
      queries.push({
        query: `INSERT INTO ride_ratings (ride_id, user_id, driver_id, driver_rating, driver_feedback, driver_rated_at)
                VALUES ($1, $2, $3, $4, $5, NOW())
                ON CONFLICT (ride_id)
                DO UPDATE SET
                driver_rating = EXCLUDED.driver_rating,
                driver_feedback = EXCLUDED.driver_feedback,
                driver_rated_at = NOW()
                returning id, driver_rating, user_rating;`,
        params: [rideId, ratedId, authorizer?.userId, rating, feedback],
      });
    } else {
      queries.push({
        query: `INSERT INTO ride_ratings (ride_id, user_id, driver_id, user_rating, user_feedback, user_rated_at)
                VALUES ($1, $2, $3, $4, $5, NOW())
                ON CONFLICT (ride_id)
                DO UPDATE SET
                user_rating = EXCLUDED.user_rating,
                user_feedback = EXCLUDED.user_feedback,
                user_rated_at = NOW()
                returning id, driver_rating, user_rating;`,
        params: [rideId, authorizer?.userId, ratedId, rating, feedback],
      });
    }
    const result = await invokeAsync("DataAccessService", {
      source: "postgres",
      query: queries,
      action: "multi",
    });

    const parsedRideResponse = parseResponse(result, "object");

    console.log("Response from postgres - ride_ratings: ", parsedRideResponse);
    if (parsedRideResponse.statusCode === 200) {
      const result = parsedRideResponse.body?.result;
      const rideRatingId = result[0]?.rows[0]?.id;
      const messageQueries = [];

      const query =
        "INSERT INTO ride_rating_messages (ride_rating_id, message_id, selected_by) VALUES ($1, $2, $3)";

      if (messages?.length) {
        for (let i = 0; i < messages.length; i++) {
          messageQueries.push({
            query,
            params: [
              rideRatingId,
              messages[i],
              authorizer?.role === "DRIVER" ? "driver" : "user",
            ],
          });
        }

        const rideRatingMsgResponse = await invokeAsync("DataAccessService", {
          source: "postgres",
          query: messageQueries,
          action: "multi",
        });

        const paresedRideRatingMsgResponse = parseResponse(
          rideRatingMsgResponse,
          "object"
        );

        console.log(
          "Response from postgres - ride_rating_messages: ",
          paresedRideRatingMsgResponse
        );
        return {
          statusCode: 200,
          body: JSON.stringify({
            data: paresedRideRatingMsgResponse.body?.result,
            message: "Successfully Rated Ride with Message",
          }),
        };
      }

      return {
        statusCode: 200,
        body: JSON.stringify({
          data: parsedRideResponse.body,
          message: "Successfully Rated Ride",
        }),
      };
    }
  }

  return {
    statusCode: 200,
    body: JSON.stringify({
      message: "Path invalid in Rating service",
    }),
  };
};
