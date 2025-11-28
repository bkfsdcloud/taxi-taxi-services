import { invokeAsync } from "../index.mjs";

export const history = async (event) => {
  console.log("History Event: ", typeof event, event);
  const path = event.path;
  const method = event.httpMethod;
  const queryParams = event.queryStringParameters || {};
  const { requestContext, body } = event;
  const { authorizer, stage } = requestContext;
  const { rideId } = queryParams;

  if (path.endsWith("/history")) {
    const role = authorizer?.role;
    let query = `
      SELECT r.id "rideId", status ,transport_mode, category, r.requested_at FROM rides r WHERE customer_id = $1 and 
      status in ('COMPLETED','CANCELLED') order by requested_at desc;
    `;
    if (role === "DRIVER") {
      query = `
      SELECT r.id "rideId", ra.status, transport_mode, category , r.requested_at 
        FROM rides r left join ride_assignments ra on (r.id = ra.ride_id) WHERE ra.driver_id = $1 and ra.status in 
        ('ASSIGNED','REQUESTED','CANCELLED','COMPLETED','REJECTED') order by r.requested_at desc;`;
    }

    const params = [authorizer?.userId];

    const dbResult = await invokeAsync("DataAccessService", {
      source: "postgres",
      query,
      params,
      options: { returning: true },
      action: "get",
    });

    if (dbResult.$metadata.httpStatusCode === 200) {
      const cacheResponse = JSON.parse(
        new TextDecoder().decode(dbResult.Payload)
      );
      console.log("Response from postgres lambda:", cacheResponse);
      let rows = [];
      if (cacheResponse.statusCode === 200 && cacheResponse.body) {
        rows = JSON.parse(cacheResponse.body).rows;

        return {
          statusCode: 200,
          body: JSON.stringify({ data: rows, message: "Ride list found" }),
        };
      }

      return {
        statusCode: 200,
        body: JSON.stringify({ message: "No ride found " }),
      };
    }
  } else if (path.endsWith("/details")) {
    const role = authorizer?.role;
    let query = `
      SELECT r.id "rideId", r.status, pickup_location, drop_location, fare_estimated, fare_final, distance_km, duration_minutes, transport_mode, 
        category, payment_mode,requested_at, started_at , completed_at, cr.reason, cancelled_by, customer_id "riderId", ra.driver_id "driverId", 
        rr.user_rating , rr.user_feedback, r.started_at, r.completed_at
        FROM rides r left join ride_assignments ra on (r.id = ra.ride_id) 
        left join reasons cr on (r.cancel_reason_id  = cr.id) left join ride_ratings rr on (r.id = rr.ride_id)  WHERE r.id = $1 limit 1;
    `;
    if (role === "DRIVER") {
      query = `
      SELECT r.id "rideId", ra.status , pickup_location, drop_location, fare_estimated, fare_final, distance_km, duration_minutes, transport_mode, 
        category, payment_mode,requested_at, started_at , completed_at, cr.reason, customer_id "riderId", ra.driver_id "driverId",  rr.driver_rating ,
         rr.driver_feedback, r.started_at, r.completed_at, commission_amount "commissionAmount", driver_earning "driverEarning" FROM rides r left join ride_assignments ra on (r.id = ra.ride_id)
        left join reasons cr on (ra.reason_id  = cr.id) left join ride_ratings rr on (r.id = rr.ride_id) WHERE r.id = $1 and ra.driver_id = $2 limit 1`;
    }

    const params = [rideId, authorizer?.userId];

    const dbResult = await invokeAsync("DataAccessService", {
      source: "postgres",
      query,
      params,
      options: { returning: true },
      action: "get",
    });

    if (dbResult.$metadata.httpStatusCode === 200) {
      const cacheResponse = JSON.parse(
        new TextDecoder().decode(dbResult.Payload)
      );
      console.log("Response from postgres lambda:", cacheResponse);
      let rows = [];
      if (cacheResponse.statusCode === 200 && cacheResponse.body) {
        rows = JSON.parse(cacheResponse.body).rows;

        return {
          statusCode: 200,
          body: JSON.stringify({ data: rows, message: "Ride Details found" }),
        };
      }

      return {
        statusCode: 200,
        body: JSON.stringify({ message: "No ride found " }),
      };
    }
  }

  const response = {
    statusCode: 200,
    body: JSON.stringify("Hello from Lambda!"),
  };
  return response;
};
