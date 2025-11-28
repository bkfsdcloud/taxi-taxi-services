import { getClient } from "./db.mjs";
import { generateOTP } from "./otp-service/generate-otp.mjs";
import { verifyOTP } from "./otp-service/verify-otp.mjs";
import { updateLastLocation } from "./user-service/driverservice.mjs";
import { signupUser } from "./user-service/userservice.mjs";

export const handler = async (event) => {
  console.log("User service Event:", event);
  const method = event.httpMethod;
  const path =
    event.path || event.resource || (event.rawPath ? event.rawPath : "") || "";
  const userId = event.requestContext?.authorizer?.userId;
  console.log("path:", path);
  const body = event.body ? JSON.parse(event.body) : {};
  let response;

  try {
    switch (true) {
      case path.match("/last-location") && method === "PUT":
        response = await updateLastLocation(userId, body);
        break;
      case path.endsWith("/signup") && method === "POST":
        response = await signupUser(body);
        break;
      case path.endsWith("/generate-otp") && method === "POST":
        response = await generateOTP(body.phone);
        break;
      case path.endsWith("/verify-otp") && method === "POST":
        response = await verifyOTP(body.phone, body.otp);
        break;
      case path.match("/users") && method === "GET":
        response = await getUser(userId);
        break;
      case path.match("/users") && method === "PUT":
        response = await updateUser({ ...body, id: userId });
        break;
      case path.match("/users") && method === "DELETE":
        response = await deleteUser(userId);
        break;
      default:
        response = {
          statusCode: 404,
          body: JSON.stringify({ message: "Path not found" }),
        };
    }
  } catch (err) {
    console.error("Error:", err);
    response = {
      statusCode: 500,
      body: JSON.stringify({ error: err.message }),
    };
  }
  return {
    ...response,
    headers: { "Content-Type": "application/json" },
  };
};
// async function signupUser(data) {
//   const client = await getClient();
//   // const redis = getRedisClient();

//   try {

//     // 3️⃣ Create new user
//     const insertQuery = `
//       INSERT INTO users (name, email, phone, password, role, profile_image_url, is_active, device_id, created_at, updated_at)
//       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
//       RETURNING id, phone;
//     `;
//     const values = [
//       data.name || "Guest",
//       data.email || null,
//       data.phone,
//       data.password || null,
//       data.role || "Guest",
//       data.profileImageUrl || null,
//       data.isActive ?? true,
//       data.deviceid || null,
//     ];
//     const result = await client.query(insertQuery, values);
//     const user = result.rows[0];

//     // Store OTP in Redis cache
//     await redis.setex(`otp:user:${user.id}`, 300, otp);

//     await client.end();
//     return {
//       statusCode: 201,
//       body: JSON.stringify({
//         message: "New user created. OTP generated and cached.",
//         userId: user.id,
//         phone: user.phone,
//         role: user.role,
//         otp, // ⚠️ only for testing
//       }),
//     };
//   } catch (error) {
//     console.error("Error during signupUser:", error);
//     await client.end();
//     return {
//       statusCode: 500,
//       body: JSON.stringify({ message: "Server error", error: error.message }),
//     };
//   }
// }

// function generateOTP(phone) {
//   const otp = Math.floor(100000 + Math.random() * 900000).toString();
//   return {
//     statusCode: 200,
//     body: JSON.stringify({
//       message: "OTP Generated",
//       phone: phone,
//       otp, // ⚠️ only fors testing
//     }),
//   };
// }

// async function verifyOtp(userId, enteredOtp) {
//   const cachedOtp = await redis.get(`otp:user:${userId}`);

//   if (!cachedOtp) {
//     return { success: false, message: "OTP expired or not found" };
//   }

//   if (cachedOtp === enteredOtp) {
//     await redis.del(`otp:user:${userId}`); // optional cleanup
//     return await getUser(userId);
//   } else {
//     return { success: false, message: "Invalid OTP" };
//   }
// }

async function getUser(id) {
  const client = await getClient();
  // phone = $3, password = $4, role = $5, profile_image_url = $6, is_active = $7, device_id = $8,
  const query = `
   SELECT * FROM users WHERE id = $1;
 `;
  const values = [id];
  try {
    const result = await client.query(query, values);

    console.log("Response from database:", result);
    if (result.rows.length === 0) {
      return {
        statusCode: 404,
        body: JSON.stringify({ message: "No records found" }),
      };
    }

    return {
      statusCode: 200,
      body: JSON.stringify(result.rows[0]),
    };
  } catch (error) {
    console.log("Error while executing query: ", error);
  } finally {
    await client.end();
  }
}
async function updateUser(data) {
  const client = await getClient();
  // phone = $3, password = $4, role = $5, profile_image_url = $6, is_active = $7, device_id = $8,
  const query = `
   UPDATE users
   SET name = $1, email = $2, gender = $3, date_of_birth = $4, updated_at = NOW()
   WHERE id = $5 RETURNING *;
 `;
  const values = [
    data.name,
    data.email,
    data.gender,
    data.dateOfBirth,
    data.id,
  ];
  try {
    const result = await client.query(query, values);
    await client.end();
    if (result.rows.length === 0) {
      return {
        statusCode: 404,
        body: JSON.stringify({ message: "User not found" }),
      };
    }
    return {
      statusCode: 200,
      body: JSON.stringify({ message: "User updated", user: result.rows[0] }),
    };
  } catch (error) {
    console.log("Error while executing query: ", error);
  } finally {
    await client.end();
  }
}
async function deleteUser(id) {
  const client = await getClient();
  try {
    const result = await client.query(
      "DELETE FROM users WHERE id = $1 RETURNING id",
      [id]
    );
    await client.end();
    if (result.rowCount === 0) {
      return {
        statusCode: 404,
        body: JSON.stringify({ message: "User not found" }),
      };
    }
    return {
      statusCode: 200,
      body: JSON.stringify({ message: "User deleted" }),
    };
  } catch (error) {
    console.log("Error while executing query: ", error);
  } finally {
    await client.end();
  }
}
