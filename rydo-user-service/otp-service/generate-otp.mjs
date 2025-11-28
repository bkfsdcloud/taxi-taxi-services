import Redis from "ioredis";
const redis = new Redis({
  host: process.env.REDIS_HOST,
  port: 6379,
  connectTimeout: 10000
});
export async function generateOTP(phone){

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    await redis.setex(`otp:user:${phone}`, 300, otp);
  return {
    statusCode: 200,
    body: JSON.stringify({
      message: "OTP Generated",
      phone: phone,
      otp, // ⚠️ only fors testing
    }),
  };
}