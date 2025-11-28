import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";

import { updateStatus } from "./services/updateStatus.mjs";
import { createRide } from "./services/createRide.mjs";
import { getStatus } from "./services/getStatus.mjs";
import { notify } from "./services/notifier.mjs";
import { cancelRide } from "./services/cancelRide.mjs";

const lambda = new LambdaClient({ region: "ap-south-1" });

export const handler = async (event) => {
  console.log("event : ", event);
  const path = event.path;
  const method = event.httpMethod;
  const queryParams = event.queryStringParameters || {};
  const { requestContext, body } = event;
  const { authorizer, stage } = requestContext;

  if (path.endsWith("/ride") && method === "POST") {
    const rideObj = JSON.parse(body || "{}");

    return createRide(rideObj, authorizer, stage);
  } else if (path.endsWith("/status") && method === "GET") {
    return getStatus(authorizer);
  } else if (path.endsWith("/status") && method === "PUT") {
    const requestBody = JSON.parse(body || "{}");

    return updateStatus(requestBody, authorizer, stage);
  } else if (path.endsWith("/cancel") && method === "PUT") {
    const requestBody = JSON.parse(body || "{}");

    return cancelRide(requestBody, authorizer, stage);
  } else if (path.endsWith("/driver") && method === "GET") {
    const { id } = queryParams;

    const key = `ride:status:${id}`;
    const result = await invokeAsync("DataAccessService", {
      key,
      action: "status",
      source: "redis",
    });

    if (result.$metadata.httpStatusCode === 200) {
      const cacheResponse = JSON.parse(
        new TextDecoder().decode(result.Payload)
      );
      console.log("Response from cache lambda:", cacheResponse);
      if (cacheResponse.statusCode === 200 && cacheResponse.body) {
        return {
          statusCode: 200,
          body: JSON.stringify({
            data: JSON.parse(cacheResponse.body),
            message: "Drivers found",
          }),
        };
      }
    }
  } else if (path.endsWith("/available") && method === "POST") {
    const requestBody = JSON.parse(body || "{}");
    const { rideData, latitude, longitude } = requestBody;

    console.log("rideData: ", rideData);
    if (rideData?.id > 0) {
      const key = `ride:status:${rideData?.id}`;
      const result = await invokeAsync("DataAccessService", {
        key,
        action: "hget",
        source: "redis",
      });

      if (result.$metadata.httpStatusCode === 200) {
        const cacheResponse = JSON.parse(
          new TextDecoder().decode(result.Payload)
        );
        console.log("Response from cache lambda:", cacheResponse);
        if (
          cacheResponse.statusCode === 200 &&
          cacheResponse.body &&
          cacheResponse.body?.pickupLat
        ) {
          return notify(
            cacheResponse.body,
            stage,
            "Searching for drivers",
            rideData?.radiusKm
          );
        }
      }
    } else {
      const result = await invokeAsync("DataAccessService", {
        key: "drivers",
        value: { latitude, longitude },
        action: "geosearch-driver",
        source: "redis",
      });

      if (result.$metadata.httpStatusCode === 200) {
        const cacheResponse = JSON.parse(
          new TextDecoder().decode(result.Payload)
        );
        console.log("Response from geosearch lambda:", cacheResponse);
        if (cacheResponse.statusCode === 200 && cacheResponse.body) {
          return {
            statusCode: 200,
            body: JSON.stringify({
              data: cacheResponse.body,
              message: "Drivers found",
            }),
          };
        }
      }
      return {
        statusCode: 200,
        body: JSON.stringify({
          message: "No Drivers found",
        }),
      };
    }
  }

  return {
    statusCode: 200,
    body: JSON.stringify({ message: "Invalid path" }),
  };
};

export async function invokeAsync(functionName, payload) {
  return await lambda.send(
    new InvokeCommand({
      FunctionName: functionName,
      InvocationType: "RequestResponse",
      Payload: Buffer.from(JSON.stringify(payload)),
    })
  );
}

export function invoke(functionName, payload) {
  lambda.send(
    new InvokeCommand({
      FunctionName: functionName,
      InvocationType: "Event",
      Payload: Buffer.from(JSON.stringify(payload)),
    })
  );
}

export function parseResponse(response, returnType) {
  if (response.$metadata.httpStatusCode === 200) {
    try {
      const cacheResponse = JSON.parse(
        new TextDecoder().decode(response.Payload)
      );
      if (cacheResponse.statusCode === 200 && cacheResponse.body) {
        let body = null;
        if (typeof cacheResponse.body === returnType) {
          body = cacheResponse.body;
        } else {
          body =
            returnType === "string"
              ? JSON.stringify(cacheResponse.body)
              : JSON.parse(cacheResponse.body);
          console.log("Parsed and return");
        }
        return {
          statusCode: 200,
          body: body,
        };
      }
    } catch (error) {
      console.log("Error while parsing response: ", error);
    }
  }
  return {
    statusCode: response.$metadata.httpStatusCode,
  };
}
