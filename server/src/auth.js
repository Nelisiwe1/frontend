const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const { User } = require("./models");

const secret = () => process.env.JWT_SECRET || "dev-only-change-me";

function signToken(user) {
  return jwt.sign({ sub: String(user._id), role: user.role }, secret(), { expiresIn: "12h" });
}

// Verifies the bearer token and loads the user, so deleted accounts lose access immediately.
function requireRole(...roles) {
  return async (req, res, next) => {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: "Please log in." });
    try {
      const payload = jwt.verify(token, secret());
      const user = await User.findById(payload.sub);
      if (!user) return res.status(401).json({ error: "Account no longer exists." });
      if (roles.length && !roles.includes(user.role)) {
        return res.status(403).json({ error: "You don't have access to this." });
      }
      req.user = user;
      next();
    } catch {
      res.status(401).json({ error: "Session expired. Please log in again." });
    }
  };
}

const hashPassword = (pw) => bcrypt.hash(pw, 10);
const checkPassword = (pw, hash) => bcrypt.compare(pw, hash);

module.exports = { signToken, requireRole, hashPassword, checkPassword };
