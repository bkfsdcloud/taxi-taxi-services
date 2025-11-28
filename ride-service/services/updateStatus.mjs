import { invoke, invokeAsync, parseResponse } from "../index.mjs";
import { notify } from "./notifier.mjs";

export async function updateStatus(body, authorizer, stage) {
  const { rideData } = body;
  const { status } = rideData;
  const rideId = rideData?.id;
  let query = "";
  let params = [];

  if (status === "ACCEPTED") {
    query = `
        UPDATE rides SET status = 'ASSIGNED', driver_id = $2
        WHERE id = $1 AND driver_id IS NULL
        RETURNING driver_id;
      `;
    params = [rideData?.id, authorizer?.userId];

    const primaryResult = await invokeAsync("DataAccessService", {
      source: "postgres",
      query: [{ query, params }],
      action: "multi",
    });

    const parsedPrimaryResult = parseResponse(primaryResult, "object");
    console.log("Response from primary result:", parsedPrimaryResult);

    if (parsedPrimaryResult.statusCode === 200) {
      const updatedBody = parsedPrimaryResult.body;

      console.log("Response from primary result rows:", updatedBody.result);
      if (updatedBody.result && updatedBody.result[0]?.rowCount > 0) {
        const queries = [
          {
            query:
              "UPDATE ride_assignments SET status = $1 WHERE ride_id = $2 and driver_id = $3",
            params: [status, rideData?.id, authorizer?.userId],
          },
          {
            query:
              "UPDATE ride_assignments SET status = $1 WHERE ride_id = $2 and status = 'REQUESTED'",
            params: ["EXPIRED", rideData?.id],
          },
        ];
        const dbResult = await invokeAsync("DataAccessService", {
          source: "postgres",
          query: queries,
          action: "multi",
        });

        if (dbResult.$metadata.httpStatusCode === 200) {
          const cacheResponse = JSON.parse(
            new TextDecoder().decode(dbResult.Payload)
          );
          console.log("Response from postgres lambda:", cacheResponse);
          if (cacheResponse.statusCode === 200 && cacheResponse.body) {
            const dataset = {
              status: "ASSIGNED",
              driverId: authorizer?.userId,
            };

            return getConnectionDetails(
              rideId,
              dataset,
              authorizer?.role,
              "Successfully Accepted the ride. Navigating to pickup point",
              "Driver Accepted and on his way",
              stage
            );
          }
        }
      } else {
        query = `
        UPDATE ride_assignments SET status = 'EXPIRED'
        WHERE ride_id = $1 and driver_id = $2 AND status = 'REQUESTED';
      `;
        params = [rideData?.id, authorizer?.userId];

        invoke("DataAccessService", {
          source: "postgres",
          query,
          params,
          action: "update",
        });

        return {
          statusCode: 200,
          body: JSON.stringify({
            message: "Ride already accepted by another driver",
          }),
        };
      }
    }
  } else if (status === "REJECTED") {
    query = `
        UPDATE ride_assignments SET status = $1, reason_id = $4 WHERE ride_id = $2 and driver_id = $3;
      `;
    params = [
      rideData?.status,
      rideData?.id,
      authorizer?.userId,
      rideData?.reason,
    ];

    invoke("DataAccessService", {
      source: "redis",
      key: `ride:rejected:${rideData?.id}`,
      value: [authorizer?.userId],
      options: { ttl: 300 },
      action: "sadd",
    });

    invoke("DataAccessService", {
      source: "postgres",
      query,
      params,
      action: "update",
    });
    return {
      statusCode: 200,
      body: JSON.stringify({
        data: rideData,
        message: "Successfully rejected the ride",
      }),
    };
  } else if (status === "EXPIRED") {
    query = `
        UPDATE ride_assignments SET status = $1 WHERE ride_id = $2 and driver_id = $3;
      `;
    params = [rideData?.status, rideData?.id, authorizer?.userId];

    invoke("DataAccessService", {
      source: "postgres",
      query,
      params,
      action: "update",
    });
    return {
      statusCode: 200,
      body: JSON.stringify({
        data: rideData,
        message: "Successfully invalidated the ride",
      }),
    };
  } else if (status === "ARRIVED") {
    query = `
        UPDATE rides SET status = $1 WHERE id = $2;
      `;
    params = [rideData?.status, rideData?.id];

    invoke("DataAccessService", {
      source: "postgres",
      query,
      params,
      action: "update",
    });

    return getConnectionDetails(
      rideData?.id,
      rideData,
      authorizer?.role,
      "Successfully Arrived",
      "Captain Reached the pickup point",
      stage
    );
  } else if (status === "ONGOING") {
    const rideId = rideData?.id;
    query = `
        UPDATE rides SET status = $1, started_at = NOW() WHERE id = $2 ;
      `;
    params = [rideData?.status, rideId];

    const dbResult = await invokeAsync("DataAccessService", {
      source: "postgres",
      query,
      params,
      action: "update",
    });

    if (dbResult.$metadata.httpStatusCode === 200) {
      const cacheResponse = JSON.parse(
        new TextDecoder().decode(dbResult.Payload)
      );
      console.log("Response from postgres lambda:", cacheResponse);
      if (cacheResponse.statusCode === 200) {
        console.log("Result: ", cacheResponse.body);

        invoke("DataAccessService", {
          key: `driver:${authorizer?.userId}`,
          value: { status: "NOT_AVAILABLE" },
          action: "hset",
          source: "redis",
        });

        return getConnectionDetails(
          rideId,
          rideData,
          authorizer?.role,
          "Ride started. Navigating to drop point",
          "Ride started! Sit back and relax",
          stage
        );
      }
    }
  } else if (status === "COMPLETED") {
    const rideId = rideData?.id;
    const queries = [
      {
        query:
          "UPDATE rides SET status = $1, completed_at = NOW(), fare_final = $3 WHERE id = $2",
        params: [rideData?.status, rideId, rideData?.finalFare],
      },
      {
        query:
          "UPDATE ride_assignments SET status = $1 WHERE ride_id = $2 and driver_id = $3",
        params: [rideData?.status, rideData?.id, authorizer?.userId],
      },
    ];
    const dbResult = await invokeAsync("DataAccessService", {
      source: "postgres",
      query: queries,
      action: "multi",
    });

    if (dbResult.$metadata.httpStatusCode === 200) {
      const cacheResponse = JSON.parse(
        new TextDecoder().decode(dbResult.Payload)
      );
      if (cacheResponse.statusCode === 200 && cacheResponse.body) {
        console.log("Result: ", cacheResponse.body);

        invoke("DataAccessService", {
          key: `ride:status:${rideId}`,
          value: { status },
          action: "hset",
          // options: { ttl: 300 },
          source: "redis",
        });

        invoke("DataAccessService", {
          key: `driver:${authorizer?.userId}`,
          value: { status: "AVAILABLE" },
          action: "hset",
          source: "redis",
        });

        return getConnectionDetails(
          rideId,
          rideData,
          authorizer?.role,
          "Ride completed successfully",
          "Ride completed ! Initiating payment",
          stage
        );
      }
    }
  }

  return {
    statusCode: 200,
    body: "Status updated",
  };
}

async function getConnectionDetails(
  rideId,
  dataset,
  role,
  defMessage,
  message,
  stage
) {
  const key = `ride:status:${rideId}`;
  const isDriver = role === "DRIVER";
  const resp = await invokeAsync("DataAccessService", {
    key,
    value: dataset,
    action: "ridestatus",
    // options: { ttl: 300 },
    source: "redis",
  });
  if (resp.$metadata.httpStatusCode === 200) {
    const cacheResponse = JSON.parse(new TextDecoder().decode(resp.Payload));
    console.log("Response from cache lambda:", cacheResponse);
    if (cacheResponse.statusCode === 200 && cacheResponse.body) {
      const details = cacheResponse.body;

      if (isDriver ? details?.riderConnectionId : details?.driverConnectionId) {
        return notify(
          {
            data: {
              id: rideId,
              status: details?.status,
              riderId: details?.riderId,
              driverId: details?.driverId,
            },
            message,
          },
          stage,
          "",
          "",
          isDriver ? details?.riderConnectionId : details?.driverConnectionId
        );
      }

      return {
        statusCode: 200,
        body: JSON.stringify({
          data: cacheResponse.body,
          message: "Rider connection id missing",
        }),
      };
    }
  }

  return {
    statusCode: 200,
    body: JSON.stringify({
      data: { ...dataset },
      message: defMessage,
    }),
  };
}
