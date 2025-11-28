import { invokeAsync, parseResponse } from "../index.mjs";
import { notify } from "./notifier.mjs";

export async function cancelRide(requestBody, authorizer, stage) {
  const { reason, rideData } = requestBody;
  const { id } = rideData;
  const role = authorizer?.role;
  const userId = authorizer?.userId;

  if (
    ["PENDING", "REQUESTED", "ASSIGNED", "ARRIVED"].includes(rideData?.status)
  ) {
    let searchDriver =
      role === "DRIVER" &&
      (rideData?.status === "ASSIGNED" || rideData?.status === "ARRIVED");
    const notifyUser = rideData?.status !== "PENDING";
    // PENDING - user
    // REQUESTED - user
    const queries = [];

    if (role === "RIDER") {
      queries.push({
        query: `
             UPDATE rides SET status = $1, cancel_reason_id = $4, cancelled_by = $3 WHERE id = $2;
           `,
        params: ["CANCELLED", id, userId, reason],
      });
    }

    if (rideData?.status === "ASSIGNED" || rideData?.status === "ARRIVED") {
      queries.push({
        query:
          "UPDATE ride_assignments SET status = $1, reason_id = $3 WHERE ride_id = $2 and status = 'ACCEPTED'",
        params: ["CANCELLED", id, reason],
      });
      if (searchDriver) {
        queries.push({
          query: `UPDATE rides SET driver_id = null, status ='PENDING' WHERE id = $1 and driver_id = $2 returning id, status, drop_location "dropLocation",drop_lat "dropLat",
            drop_lng "dropLng",pickup_location "pickupLocation",pickup_lat "pickupLat",pickup_lng "pickupLng", distance_km "distanceKm", 
            driver_earning "driverEarning", fare_estimated "fareEstimated", duration_minutes "durationMin";`,
          params: [id, userId],
        });
      }
    }
    const dbResult = await invokeAsync("DataAccessService", {
      source: "postgres",
      query: queries,
      action: "multi",
    });

    if (role === "DRIVER") {
      invoke("DataAccessService", {
        source: "redis",
        key: `ride:cancelled:${rideData?.id}`,
        value: [authorizer?.userId],
        options: { ttl: 600 },
        action: "sadd",
      });
    }

    if (dbResult.$metadata.httpStatusCode === 200 && notifyUser) {
      const cacheResponse = JSON.parse(
        new TextDecoder().decode(dbResult.Payload)
      );
      console.log("Response from postgres lambda:", cacheResponse);
      if (cacheResponse.statusCode === 200 && cacheResponse.body) {
        if (searchDriver) {
          const result = cacheResponse.body.result;
          console.log("result from cancel update query: ", result);
          const returnData =
            result?.length > 0
              ? result[1]?.rows?.length > 0
                ? result[1]?.rows[0]
                : {}
              : {};

          const cacheRes = await invokeAsync("DataAccessService", {
            key: `ride:status:${id}`,
            value: ["driverId", "driverConnectionId"],
            action: "hdel",
            source: "redis",
          });
          notify(returnData, stage, "Looking for drivers", 5);

          const parsedResp = parseResponse(cacheRes, "object");

          if (parsedResp.statusCode === 200) {
            return notify(
              { data: returnData, message: "Assigned new driver" },
              stage,
              "Assigned new driver",
              5,
              parsedResp.body?.riderConnectionId
            );
          }
        } else {
          const cacheResult = await invokeAsync("DataAccessService", {
            key: `ride:status:${id}`,
            action: "ridestatus-all",
            source: "redis",
          });

          if (cacheResult.$metadata.httpStatusCode === 200) {
            const cacheResponse = JSON.parse(
              new TextDecoder().decode(cacheResult.Payload)
            );
            console.log("Response from geosearch lambda:", cacheResponse);
            if (cacheResponse.statusCode === 200 && cacheResponse.body) {
              const rideDetails = cacheResponse.body;
              const connectionId =
                role === "DRIVER"
                  ? rideDetails?.riderConnectionId
                  : rideDetails?.driverConnectionId;
              const message = `Ride cancelled by ${
                role === "DRIVER" ? "Driver" : "Rider"
              }`;

              if (connectionId) {
                return notify({ id: id, message }, stage, "", "", connectionId);
              }

              return {
                statusCode: 200,
                body: JSON.stringify({
                  data: cacheResponse.body,
                  message: "Successfully cancelled the ride without notifying",
                }),
              };
            }
          }
        }
      }
    }

    return {
      statusCode: 200,
      body: JSON.stringify({
        message: "Successfully cancelled the ride",
      }),
    };
  }

  return {
    statusCode: 200,
    body: JSON.stringify({
      message: "Ride cannot be cancelled",
    }),
  };
}
