import {
  ApiGatewayManagementApiClient,
  PostToConnectionCommand,
} from "@aws-sdk/client-apigatewaymanagementapi";
import { invoke, invokeAsync, parseResponse } from "../index.mjs";

export async function notify(
  rideData,
  stage,
  defMessage,
  radiusKm,
  connectionId,
  radiusCount = 3
) {
  if (connectionId) {
    const apiGwClient = new ApiGatewayManagementApiClient({
      endpoint: `https://${process.env.SOCKET_ENDPOINT}/${stage}`,
    });

    try {
      console.log("rideData for notification: ", rideData);
      await apiGwClient.send(
        new PostToConnectionCommand({
          ConnectionId: connectionId,
          Data: JSON.stringify(rideData),
        })
      );

      console.log(`✅ Message sent to → ${connectionId}`);
    } catch (err) {
      if (err.$metadata?.httpStatusCode === 410) {
        console.log(`⚠️ Stale connection (${connectionId}), cleaning up Redis`);
      } else {
        console.error("❌ Send failed:", err);
      }
    }
    return {
      statusCode: 200,
      body: JSON.stringify({
        data: rideData?.data,
        message: `Notified user ${connectionId}`,
      }),
    };
  }

  const rideId = rideData?.id;
  const cacheResult = await invokeAsync("DataAccessService", {
    source: "redis",
    key: "drivers",
    value: {
      rideId: rideData?.id,
      latitude: rideData.pickupLat,
      longitude: rideData.pickupLng,
      radiusKm: radiusKm,
      count: radiusCount,
    },
    action: "geosearch-driver",
  });

  let message = defMessage;
  const cacheResponse = parseResponse(cacheResult, "object");
  if (cacheResponse.statusCode === 200) {
    console.log(
      `Response from geosearch lambda for ${radiusKm} km: `,
      cacheResponse.body
    );
    const drivers = cacheResponse.body?.drivers;
    const rejectedDrivers = cacheResponse.body?.rejectedDrivers || [];
    const cancelledDrivers = cacheResponse.body?.cancelledDrivers || [];
    if (drivers) {
      message = `Ride ${rideId} Successfully Requested`;

      const queries = [];
      const connections = [];

      for (let i = 0; i < drivers.length; i++) {
        const driverInfo = drivers[i];
        const receiverConn = driverInfo.connectionId;
        const details = driverInfo.details;
        if (
          receiverConn &&
          details?.status === "ACTIVE" &&
          !rejectedDrivers.includes(driverInfo?.driverId) &&
          !cancelledDrivers.includes(driverInfo?.driverId)
        ) {
          connections.push(receiverConn);
          queries.push({
            query:
              "INSERT INTO ride_assignments (driver_id, ride_id, status ) VALUES ($1, $2, $3)",
            params: [driverInfo?.driverId, rideId, "REQUESTED"],
          });
        }
      }
      if (connections?.length) {
        invoke("DataAccessService", {
          source: "postgres",
          query: queries,
          action: "multi",
        });

        rideData = { ...rideData, status: "REQUESTED" };

        const payload = JSON.stringify({
          message: "Ride Request!",
          data: rideData,
          timestamp: new Date().toISOString(),
        });

        const apiGwClient = new ApiGatewayManagementApiClient({
          endpoint: `https://${process.env.SOCKET_ENDPOINT}/${stage}`,
        });

        try {
          for (let i = 0; i < connections.length; i++) {
            await apiGwClient.send(
              new PostToConnectionCommand({
                ConnectionId: connections[i],
                Data: payload,
              })
            );

            console.log(`✅ Message sent to → ${connections[i]}`);
          }
        } catch (err) {
          if (err.$metadata?.httpStatusCode === 410) {
            console.log(
              `⚠️ Stale connection (${receiverConn}), cleaning up Redis`
            );
          } else {
            console.error("❌ Send failed:", err);
          }
        }
        return {
          statusCode: 200,
          body: JSON.stringify({
            data: rideData,
            message: `Notified  ${connections.length} drivers`,
          }),
        };
      } else {
        return {
          statusCode: 200,
          body: JSON.stringify({
            data: rideData,
            message: `No drivers found within ${radiusKm} km of ${radiusCount} driver(s)`,
          }),
        };
      }
    }

    return {
      statusCode: 200,
      body: JSON.stringify({ data: rideData, message }),
    };
  }
}
