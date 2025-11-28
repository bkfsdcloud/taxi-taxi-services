import { getClient } from "../db.mjs";
import { generateToken } from "../utils/tokengenerator.mjs";

export async function signupUser(data) {
  const client = await getClient();

  try {
    //Insert user into DB
    const insertQuery = `
      INSERT INTO users (
        name, email, phone, password, role,
        profile_image_url, is_active, device_id,
        created_at, updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
      RETURNING id, name, email, phone, role, profile_image_url, is_active, device_id;
    `;

    const values = [
      data.name || "Guest",
      data.email || null,
      data.phone,
      data.password || null,
      data.role,
      data.profileImageUrl || null,
      data.isActive ?? true,
      data.deviceId || null,
    ];

    const result = await client.query(insertQuery, values);
    const user = result.rows[0];

    // Generate Token using reusable utility
    const token = generateToken(user);

    // Return response
    return {
      statusCode: 201,
      body: JSON.stringify({
        message: "New user created successfully.",
        ...user,
        token,
      }),
    };
  } catch (error) {
    console.error("Error during signupUser:", error);

    return {
      statusCode: 500,
      body: JSON.stringify({
        message: "Server error during signup",
        error: error.message,
      }),
    };
  } finally {
    await client.end();
  }
}
