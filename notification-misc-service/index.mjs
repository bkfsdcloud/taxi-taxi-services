import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";
import { favourites } from "./services/favourites.mjs";
import { notification } from "./services/notification.mjs";
import { history } from "./services/history.mjs";
import { wallet } from "./services/wallet.mjs";
import { rating } from "./services/rating.mjs";
import { misc } from "./services/misc.mjs";


const lambda = new LambdaClient({ region: "ap-south-1" });

export const handler = async (event) => {
  const path = event.path;
  const method = event.httpMethod;
  const queryParams = event.queryStringParameters || {};
  const { requestContext, body } = event;
  const { authorizer, stage } = requestContext;

  if (path.indexOf("/notification") != -1) {
    return notification(event);
  } else if (path.indexOf("/favourites") != -1) {
    return favourites(event);
  } else if (path.indexOf("/history") != -1) {
    return history(event);
  } else if (path.indexOf("/wallet") != -1) {
    return wallet(event);
  } else if (path.indexOf("/rating") != -1) {
    return rating(event);
  } else if (path.indexOf("/misc") != -1) {
    return misc(event);
  }

  const response = {
    statusCode: 200,
    body: JSON.stringify({ message: "Invalid Path" }),
  };
  return response;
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
  }
  return {
    statusCode: response.$metadata.httpStatusCode,
  };
}
