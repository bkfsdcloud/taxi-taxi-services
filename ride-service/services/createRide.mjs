import { invoke, invokeAsync } from "../index.mjs";
import { notify } from "./notifier.mjs";

export async function createRide(rideObj, authorizer, stage) {
  const query = `
      INSERT INTO rides (
        customer_id, status, pickup_lat, pickup_lng, pickup_location,
        drop_lat, drop_lng, drop_location, distance_km, duration_minutes,
        fare_estimated, transport_mode, category, payment_mode, commission_amount, driver_earning
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
      RETURNING id;
    `;

  const params = [
    authorizer?.userId,
    "PENDING",
    rideObj.pickupLat,
    rideObj.pickupLng,
    rideObj.pickupLocation,
    rideObj.dropLat,
    rideObj.dropLng,
    rideObj.dropLocation,
    rideObj.distanceKm,
    rideObj.duration,
    rideObj.fareEstimated,
    rideObj.transportMode,
    rideObj.category,
    rideObj.paymentMethod,
    rideObj.commissionAmount,
    rideObj.driverEarning,
  ];

  const result = await invokeAsync("DataAccessService", {
    source: "postgres",
    query,
    params,
    options: { returning: true },
    action: "save",
  });

  if (result.$metadata.httpStatusCode === 200) {
    const cacheResponse = JSON.parse(new TextDecoder().decode(result.Payload));
    console.log("Response from postgres lambda:", cacheResponse);
    if (cacheResponse.statusCode === 200 && cacheResponse.body) {
      const rows = JSON.parse(cacheResponse.body).rows;

      console.log("rows: ", typeof rows);
      const rideId = rows[0].id;
      const key = `ride:status:${rideId}`;
      const dataset = {
        id: rideId,
        status: "PENDING",
        pickupLat: rideObj.pickupLat,
        pickupLng: rideObj.pickupLng,
        pickupLocation: rideObj.pickupLocation,
        dropLat: rideObj.dropLat,
        dropLng: rideObj.dropLng,
        dropLocation: rideObj.dropLocation,
        fareEstimated: rideObj.fareEstimated,
        distanceKm: rideObj.distanceKm,
        riderId: authorizer?.userId,
        commissionAmount: rideObj.commissionAmount,
        driverEarning: rideObj.driverEarning,
      };

      invoke("DataAccessService", {
        key,
        value: dataset,
        action: "ridestatus",
        options: {
          ttl: dataset?.fareEstimated ? dataset?.fareEstimated * 60 : 300,
        },
        source: "redis",
      });

      return notify(dataset, stage, "Ride created successfully", 20);
    }
  }

  return {
    statusCode: 200,
    body: "Status updated",
  };
}
