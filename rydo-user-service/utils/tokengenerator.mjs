import jwt from "jsonwebtoken";

const JWT_SECRET = process.env.JWT_SECRET || "super_secret_key";

/**
 * Generate a JWT token for a user
 * @param {Object} user - User object with id, phone, and role
 * @param {String} [expiresIn='1h'] - Token expiry duration
 * @returns {String} JWT token
 */
export function generateToken(user, expiresIn = "1h") {
  if (!user?.id || !user?.phone) {
    throw new Error("Invalid user data for token generation");
  }

  return jwt.sign(
    {
      userId: user.id,
      phone: user.phone,
      role: user.role || "GUEST",
    },
    JWT_SECRET,
    { expiresIn }
  );
}
