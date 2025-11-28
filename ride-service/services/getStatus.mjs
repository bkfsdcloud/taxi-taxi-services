import { invoke, invokeAsync } from "../index.mjs";

export async function getStatus(authorizer) {
  const role = authorizer?.role;
  let query = `
      SELECT r.id, r.status, pickup_lat, pickup_lng, pickup_location,
        drop_lat, drop_lng, drop_location, fare_estimated, distance_km, duration_minutes, transport_mode, 
        category, payment_mode, customer_id "riderId", ra.driver_id "driverId", commission_amount "commissionAmount", driver_earning "driverEarning"  FROM rides r left join ride_assignments ra on (r.id = ra.ride_id)
        WHERE customer_id = $1 and r.status not in ('COMPLETED','CANCELLED') LIMIT 1;
    `;
  if (role === "DRIVER") {
    query = `
      SELECT r.id, r.status, pickup_lat, pickup_lng, pickup_location,
        drop_lat, drop_lng, drop_location, fare_estimated, distance_km, duration_minutes, transport_mode, 
        category, payment_mode, customer_id "riderId", ra.driver_id "driverId", commission_amount "commissionAmount", driver_earning "driverEarning" FROM rides r left join ride_assignments ra on (r.id = ra.ride_id) WHERE ra.driver_id = $1
        and ra.status in ('REQUESTED','ACCEPTED') and r.status not in ('CANCELLED','COMPLETED') order by ra.id LIMIT 1;`;
  }

  const params = [authorizer?.userId];

  const dbResult = await invokeAsync("DataAccessService", {
    source: "postgres",
    query,
    params,
    options: { returning: true },
    action: "get",
  });

  let rows = {};
  if (dbResult.$metadata.httpStatusCode === 200) {
    const cacheResponse = JSON.parse(
      new TextDecoder().decode(dbResult.Payload)
    );
    console.log("Response from postgres lambda:", cacheResponse);
    if (cacheResponse.statusCode === 200 && cacheResponse.body) {
      rows = JSON.parse(cacheResponse.body).rows[0];

      if (rows) {
        const rideId = rows.id;

        const key = `ride:status:${rideId}`;

        let dataset = {
          id: rideId,
          status: rows.status,
          pickupLat: rows.pickup_lat,
          pickupLng: rows.pickup_lng,
          pickupLocation: rows.pickup_location,
          dropLat: rows.drop_lat,
          dropLng: rows.drop_lng,
          dropLocation: rows.drop_location,
          fareEstimated: rows.fare_estimated,
          distanceKm: rows.distance_km,
        };

        if (role === "DRIVER") {
          dataset = { ...dataset, driverId: authorizer?.userId };
        } else {
          dataset = { ...dataset, riderId: authorizer?.userId };
        }

        invoke("DataAccessService", {
          key,
          value: dataset,
          action: "ridestatus",
          // options: {
          //   ttl: dataset?.fareEstimated ? dataset?.fareEstimated * 60 : 300,
          // },
          source: "redis",
        });
        return {
          statusCode: 200,
          body: JSON.stringify({ data: rows, message: "1 active ride found" }),
        };
      }
    }
  }
  return {
    statusCode: 200,
    body: JSON.stringify({ message: "No ride available" }),
  };
}
