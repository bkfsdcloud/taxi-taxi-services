import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";
import {
  ApiGatewayManagementApiClient,
  PostToConnectionCommand,
} from "@aws-sdk/client-apigatewaymanagementapi";

const lambda = new LambdaClient({ region: "ap-south-1" });

export const handler = async (event) => {
  console.log("Chat event handler:", event);
  const { requestContext } = event;

  const { domainName, stage } = requestContext;
  const apiGateway = new ApiGatewayManagementApiClient({
    endpoint: `https://${domainName}/${stage}`,
  });

  try {
    const body = JSON.parse(event.body || "{}");
    const { data } = body;

    console.log("Into chat message event: ", data);
    const { rideId, senderId, senderRole, message } = data;

    if (rideId) {
      const command = new InvokeCommand({
        FunctionName: "DataAccessService",
        InvocationType: "RequestResponse",
        Payload: JSON.stringify({
          source: "redis",
          action: "chat",
          body: { rideId, role: senderRole },
        }),
      });

      const rideResponse = await lambda.send(command);

      const parsedRideResponse = parseResponse(rideResponse, "object");

      console.log("Response from chat redis: ", parsedRideResponse);

      if (parsedRideResponse.statusCode === 200) {
        const parsedResponse = parsedRideResponse.body;
        const receiverConnectionId = parsedResponse?.connectionId;

        console.log("receiverConn id : ", receiverConnectionId);
        if (receiverConnectionId) {
          const payload = {
            event: "sendMessage",
            status: "online",
            data: { rideId, senderId, message, from: senderRole },
          };
          try {
            await apiGateway.send(
              new PostToConnectionCommand({
                ConnectionId: receiverConnectionId,
                Data: JSON.stringify(payload),
              })
            );
          } catch (error) {
            console.error("❌ Send failed:", error);
            return {
              statusCode: 200,
              body: JSON.stringify({
                message: `Error while sending message: ${error}`,
              }),
            };
          }
          return {
            statusCode: 200,
            body: JSON.stringify({
              event: "sendMessage",
              status: "online",
              message: `Chat Message sent to ${receiverConnectionId}`,
            }),
          };
        }
        return {
          statusCode: 200,
          body: JSON.stringify({
            event: "sendMessage",
            status: "offline",
            message: "Reciever is offline",
          }),
        };
      }
    }
  } catch (error) {
    console.error("❌ Lambda failed :", error);
    return {
      statusCode: 200,
      body: JSON.stringify({
        event: "sendMessage",
        message: `Error inside chat lambda : ${error}`,
      }),
    };
  }

  const response = {
    statusCode: 200,
    body: JSON.stringify("Lambda completed!"),
  };
  return response;
};

function parseResponse(response, returnType) {
  if (response.$metadata.httpStatusCode === 200) {
    const cacheResponse = JSON.parse(
      new TextDecoder().decode(response.Payload)
    );
    if (cacheResponse.statusCode === 200 && cacheResponse.body) {
      console.log("returnType : ", returnType);
      console.log("Actual type : ", typeof cacheResponse.body);
      let body = null;
      if (typeof cacheResponse.body === returnType) {
        console.log("Returning");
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
