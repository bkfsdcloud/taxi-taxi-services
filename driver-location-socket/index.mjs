import Redis from "ioredis";

const redis = new Redis({
  host: process.env.REDIS_HOST,
  port: 6379,
  connectTimeout: 10000,
});

export const handler = async (event) => {
  console.log("Driver socket event:", event);
  const { requestContext, body } = event;

  const { connectionId, routeKey, authorizer } = requestContext;
  const socketKey =
    authorizer?.role === "DRIVER" ? "driver-connections" : "rider-connections";

  try {
    switch (routeKey) {
      case "$connect": {
        if (authorizer?.userId) {
          await redis.hset(socketKey, authorizer?.userId, connectionId);
        }
        return { statusCode: 200 };
      }

      case "$disconnect": {
        if (authorizer?.userId) {
          await redis.hdel(socketKey, authorizer?.userId);
        }
        return { statusCode: 200 };
      }

      case "onLocationUpdate": {
        const { driverLocation, details } = JSON.parse(body || "{}");
        if (driverLocation) {
          await redis.geoadd("drivers", [
            driverLocation.lng,
            driverLocation.lat,
            authorizer?.userId,
          ]);
        }
        if (details) {
          const pipeline = redis.pipeline();
          const key = `driver:status:${authorizer?.userId}`;
          pipeline.hset(key, details);
          pipeline.expire(key, 300);
          await pipeline.exec();
        }
        return {
          statusCode: 200,
          body: JSON.stringify({ message: "Location Updated" }),
        };
      }

      default:
        return { statusCode: 200, body: "Unhandled route" };
    }
  } catch (err) {
    console.log("Global error: ", err);
    return { statusCode: 200, body: JSON.stringify({ message: err }) };
  }
};
