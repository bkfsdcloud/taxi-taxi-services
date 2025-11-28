import Redis from "ioredis";

// Initialize Redis
const redis = new Redis({
  host: process.env.REDIS_HOST,
  port: 6379,
  connectTimeout: 10000,
});
export async function handleRedis({ action, key, value = {}, options, body }) {
  const parsedBody = typeof body === "string" ? JSON.parse(body || {}) : body;
  switch (action) {
    case "save": {
      if (!key || value === undefined) throw new Error("Missing key or value");
      let data = typeof value === "object" ? JSON.stringify(value) : value;
      let args = [key, data];

      if (options?.ex) args.push("EX", options.ex);
      if (options?.px) args.push("PX", options.px);
      if (options?.nx) args.push("NX");
      if (options?.xx) args.push("XX");

      await redis.set(...args);
      return { statusCode: 200, body: "Redis: Saved successfully" };
    }

    case "get": {
      if (!key) throw new Error("Missing key");
      const result = await redis.get(key);
      try {
        return { statusCode: 200, body: JSON.stringify(JSON.parse(result)) };
      } catch {
        return { statusCode: 200, body: result };
      }
    }

    case "delete": {
      if (!key) throw new Error("Missing key");
      await redis.del(key);
      return { statusCode: 200, body: "Redis: Deleted successfully" };
    }

    case "geoadd": {
      if (!key || value === undefined) throw new Error("Missing key or value");
      let data = typeof value === "object" ? JSON.stringify(value) : value;
      const inputJson = typeof data === "string" ? JSON.parse(data) : data;
      await redis.geoadd(
        key,
        inputJson.longitude,
        inputJson.latitude,
        inputJson.identifier
      );
      return {
        statusCode: 200,
        body: `Location updated for ${inputJson.identifier}`,
      };
    }

    case "geosearch": {
      if (!key || value === undefined) throw new Error("Missing key or value");
      let data = typeof value === "object" ? JSON.stringify(value) : value;
      const inputJson = typeof data === "string" ? JSON.parse(data) : data;
      const { latitude, longitude, radiusKm = 20, count = 10 } = inputJson;
      const resultset = await redis.geosearch(
        key,
        "FROMLONLAT",
        longitude,
        latitude,
        "BYRADIUS",
        radiusKm,
        "km",
        "WITHDIST",
        "COUNT",
        count,
        "ASC"
      );
      return { statusCode: 200, body: resultset };
    }

    case "geosearch-driver": {
      if (!key || value === undefined) throw new Error("Missing key or value");
      let data = typeof value === "object" ? JSON.stringify(value) : value;
      const inputJson = typeof data === "string" ? JSON.parse(data) : data;
      const {
        rideId,
        latitude,
        longitude,
        radiusKm = 20,
        count = 10,
      } = inputJson;
      const resultset = await redis.geosearch(
        key,
        "FROMLONLAT",
        longitude,
        latitude,
        "BYRADIUS",
        radiusKm,
        "km",
        "WITHDIST",
        "COUNT",
        count,
        "ASC"
      );

      if (resultset.length) {
        const finalResult = [];
        for (const [driverId, distance] of resultset) {
          const connectionId = await redis.hget("driver-connections", driverId);

          const details = await redis.hgetall(`driver:status:${driverId}`);

          const positions = await redis.geopos("drivers", driverId);
          const [lng, lat] = positions[0] || ["", ""];
          const driverInfo = {
            driverId,
            connectionId,
            positions: {
              lat: parseFloat(lat),
              lng: parseFloat(lng),
            },
            distance,
            details,
          };

          finalResult.push(details ? { ...driverInfo, details } : driverInfo);
        }
        const rejectedDrivers = await redis.smembers(`ride:rejected:${rideId}`);
        const cancelledDrivers = await redis.smembers(
          `ride:cancelled:${rideId}`
        );
        return {
          statusCode: 200,
          body: { drivers: finalResult, rejectedDrivers, cancelledDrivers },
        };
      }

      return { statusCode: 400, body: "No drivers found" };
    }

    case "hset": {
      if (!key || value === undefined) throw new Error("Missing key or value");
      let data = typeof value === "object" ? JSON.stringify(value) : value;
      const inputJson = prepareValue(data);
      if (options?.ttl) {
        const pipeline = redis.pipeline();
        pipeline.hset(key, inputJson);
        pipeline.expire(key, options.ttl);
        await pipeline.exec();
      } else {
        await redis.hset(key, inputJson);
      }
      return { statusCode: 200, body: `Data Successfully Upserted` };
    }

    case "ridestatus": {
      if (!key || value === undefined) throw new Error("Missing key or value");
      let data = value;

      try {
        if (data?.driverId) {
          const connectionId = await redis.hget(
            "driver-connections",
            data?.driverId
          );
          data = { ...data, driverConnectionId: connectionId };
        }
        if (data?.riderId) {
          const connectionId = await redis.hget(
            "rider-connections",
            data?.riderId
          );
          data = { ...data, riderConnectionId: connectionId };
        }
      } catch (error) {
        console.log("Error while getting connection id: ", error);
      }

      const inputJson = prepareValue(data);
      if (options?.ttl) {
        const pipeline = redis.pipeline();
        pipeline.hset(key, inputJson);
        pipeline.expire(key, options.ttl);
        await pipeline.exec();
      } else {
        await redis.hset(key, inputJson);
      }

      const result = await redis.hgetall(key);

      return { statusCode: 200, body: result };
    }

    case "ridestatus-all": {
      if (!key || value === undefined) throw new Error("Missing key or value");

      let result = await redis.hgetall(key);

      try {
        if (result?.driverId) {
          const connectionId = await redis.hget(
            "driver-connections",
            result?.driverId
          );
          result = { ...result, driverConnectionId: connectionId };
        }
        if (result?.riderId) {
          const connectionId = await redis.hget(
            "rider-connections",
            result?.riderId
          );
          result = { ...result, riderConnectionId: connectionId };
        }
      } catch (error) {
        console.log("Error while getting connection id: ", error);
      }

      const inputJson = prepareValue(result);
      if (options?.ttl) {
        const pipeline = redis.pipeline();
        pipeline.hset(key, inputJson);
        pipeline.expire(key, options.ttl);
        await pipeline.exec();
      } else {
        await redis.hset(key, inputJson);
      }

      return { statusCode: 200, body: result };
    }

    case "hdel": {
      if (!key || value === undefined) throw new Error("Missing key or value");
      let data = typeof value === "string" ? JSON.parse(value) : value;
      await redis.hdel(key, data);
      const details = await redis.hgetall(key);
      return { statusCode: 200, body: details };
    }

    case "chat": {
      const { rideId, role } = parsedBody;

      const key = `ride:status:${rideId}`;
      const rideDetails = await redis.hgetall(key);

      const receiverId =
        role === "DRIVER" ? rideDetails?.riderId : rideDetails?.driverId;
      const receiverKey =
        role === "DRIVER" ? "rider-connections" : "driver-connections";

      const connectionId = await redis.hget(receiverKey, receiverId);
      return {
        statusCode: 200,
        body: JSON.stringify({ rideDetails, connectionId }),
      };
    }

    case "hget": {
      if (!key) throw new Error("Missing key");
      const response = await redis.hgetall(key);
      return { statusCode: 200, body: response };
    }

    case "sadd": {
      if (!key) throw new Error("Missing key");
      let data = typeof value === "string" ? JSON.parse(value) : value;

      if (options?.ttl) {
        const pipeline = redis.pipeline();
        pipeline.sadd(key, data);
        pipeline.expire(key, options.ttl);
        await pipeline.exec();
      } else {
        await redis.sadd(key, data);
      }
      return { statusCode: 200, body: "Success" };
    }

    case "status": {
      if (!key) throw new Error("Missing key");
      const response = await redis.hgetall(key);

      if (response.driverId) {
        const positions = await redis.geopos("drivers", response.driverId);
        const [lng, lat] = positions[0] || ["", ""];
        return {
          statusCode: 200,
          body: JSON.stringify({
            positions: {
              lat: parseFloat(lat),
              lng: parseFloat(lng),
            },
          }),
        };
      }
    }

    default:
      throw new Error(`Unknown Redis action: ${action}`);
  }

  function prepareValue(data) {
    return typeof data === "string" ? JSON.parse(data) : data;
  }
}
