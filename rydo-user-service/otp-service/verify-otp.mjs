import Redis from "ioredis";
import { getClient } from "../db.mjs";
import { getDriverInfo } from "../user-service/driverservice.mjs";
import { generateToken } from "../utils/tokengenerator.mjs";

const JWT_SECRET = process.env.JWT_SECRET || "super_secret_key";
const redis = new Redis({
  host: process.env.REDIS_HOST,
  port: 6379,
  connectTimeout: 10000,
});
export async function verifyOTP(phone, enteredOtp) {
  let token = "";
  console.log("phone:", phone);
  console.log("CenteredOtp:", enteredOtp);
  const client = await getClient();
  const cachedOtp = await redis.get(`otp:user:${phone}`);
  console.log("Cached OTP:", cachedOtp);
  if (!cachedOtp) {
    return {
      statusCode: 200,
      body: JSON.stringify({
        success: false,
        message: "OTP expired or not found",
      }),
    };
  }

  if (cachedOtp === enteredOtp) {
    await redis.del(`otp:user:${phone}`); // optional cleanup
    const checkQuery = `SELECT id, name, email, phone, role, profile_image_url, is_active, device_id, gender, date_of_birth "dateOfBirth" FROM users WHERE phone = $1 LIMIT 1`;
    const checkResult = await client.query(checkQuery, [phone]);
    if (checkResult.rows.length > 0) {
      const user = checkResult.rows[0];
      console.log("User:", user);
      token = generateToken(user);
      console.log("Token:", token);
      await client.end();
      // Role-specific behavior
      if (user.role?.toUpperCase() === "DRIVER") {
        // If user is a driver, delegate logic to driver function
        return await getDriverInfo(user.id, token, user);
      }
      return {
        statusCode: 200,
        body: JSON.stringify({
          message: "Existing user. Token generated.",
          userId: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
          active: user.isActive,
          deviceId: user.device_id,
          token,
          gender: user.gender,
          dateOfBirth: user.dateOfBirth,
        }),
      };
    } else {
      return {
        statusCode: 200,
        body: JSON.stringify({ message: "New user", phone }),
      };
    }
  } else {
    return {
      statusCode: 200,
      body: JSON.stringify({ message: "Invalid OTP", phone }),
    };
  }
}
