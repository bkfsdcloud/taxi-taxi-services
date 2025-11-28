import { getClient } from "../db.mjs";

/**
 * Fetch driver details and verification status.
 * Called only if the user role = DRIVER
 */
export async function getDriverInfo(userId, token, user) {
  const client = await getClient();

  try {
    const query = `
      SELECT 
        d.id AS driver_id,
        d.verified,
        d.available,
        d.latitude,
        d.longitude,
        d.rating_avg,
        d.status,
        d.vehicle_id,
        v.model AS vehicle_model,
        v.registration_number AS vehicle_reg_number,
        v.color AS vehicle_color,
        v.capacity AS vehicle_capacity,
        v.vehicle_category,
        v.vehicle_type
      FROM drivers d
      LEFT JOIN vehicles v ON d.vehicle_id = v.id
      WHERE d.user_id = $1
      LIMIT 1;
    `;
    const result = await client.query(query, [userId]);

    if (result.rows.length === 0) {
      return {
        statusCode: 404,
        body: JSON.stringify({
          message: "Vehicle not assigned for the user.",
        }),
      };
    }

    const driver = result.rows[0];

    if (!driver.verified) {
      return {
        statusCode: 403,
        body: JSON.stringify({
          message: "Driver not verified. Please contact support.",
          verified: false,
          token: null, // Set token to null for unverified drivers
        }),
      };
    }

    // Verified driver — return data
    return {
      statusCode: 200,
      body: JSON.stringify({
        message: "Driver verified. Token generated successfully.",
        userId: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        profileImageUrl: user.profile_image_url,
        active: user.is_active,
        deviceId: user.device_id,
        gender: user.gender,
        dateOfBirth: user.dateOfBirth,
        token,
        driver: {
          id: driver.id,
          verified: driver.verified,
          available: driver.available,
          latitude: driver.latitude,
          longitude: driver.longitude,
          ratingAvg: driver.rating_avg,
          status: driver.status,
          vehicleId: driver.vehicle_id,
          vehicle: driver.vehicle_id
            ? {
                id: driver.vehicle_id,
                model: driver.vehicle_model,
                registrationNumber: driver.vehicle_reg_number,
                color: driver.vehicle_color,
                capacity: driver.vehicle_capacity,
                category: driver.vehicle_category,
                type: driver.vehicle_type,
              }
            : null,
        },
      }),
    };
  } catch (error) {
    console.error("Error fetching driver info:", error);
    return {
      statusCode: 500,
      body: JSON.stringify({
        message: "Error fetching driver info",
        error: error.message,
      }),
    };
  } finally {
    await client.end();
  }
}

export async function updateLastLocation(userId, data) {
  const client = await getClient();
  const { lat, lng, status } = data;

  try {
    const query = `
      UPDATE drivers SET status = $1, latitude = $2, longitude = $3, location_updated_at = NOW()
      WHERE user_id = $4;
    `;
    const result = await client.query(query, [status, lat, lng, userId]);
    console.log("result after logout", result);

    return {
      statusCode: 200,
      body: JSON.stringify({
        message: "Updated last location",
      }),
    };
  } catch (error) {
  } finally {
    await client.end();
  }
}
