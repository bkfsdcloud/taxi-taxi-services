import jwt from "jsonwebtoken";

const JWT_SECRET = process.env.JWT_SECRET || "super_secret_key";

export const handler = async (event) => {
  console.log("Received event:", JSON.stringify(event));

  const token = event.headers?.Authorization || event.headers?.authorization;

  if (!token) {
    console.error("No token provided");
    return generatePolicy("user", "Deny", event.methodArn);
  }

  try {
    // 1️⃣ Verify the JWT token
    const decoded = jwt.verify(token.replace("Bearer ", ""), JWT_SECRET);

    console.log("Decoded token:", decoded);

    // 2️⃣ Return an "Allow" policy with context (user data)
    return generatePolicy(decoded.userId, "Allow", event.methodArn, {
      userId: decoded.userId,
      phone: decoded.phone,
      role: decoded.role,
    });
  } catch (err) {
    console.error("Token verification failed:", err.message);
    return generatePolicy("user", "Deny", event.methodArn);
  }
};

// Utility to generate IAM policy for API Gateway
function generatePolicy(principalId, effect, resource, context = {}) {
  const authResponse = {
    principalId,
  };

  if (effect && resource) {
    const policyDocument = {
      Version: "2012-10-17",
      Statement: [
        {
          Action: "execute-api:Invoke",
          Effect: effect,
          Resource: resource,
        },
      ],
    };
    authResponse.policyDocument = policyDocument;
  }

  // Add user context so main Lambda can access it via event.requestContext.authorizer
  authResponse.context = context;

  return authResponse;
}
