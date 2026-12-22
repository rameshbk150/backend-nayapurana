import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";

import { allowFrontendCors, isTrustedFrontendOrigin } from "./config/frontend-origin.js";
import { PRODUCT_IMAGE_PATH, productImageDirectory } from "./services/product-images.service.js";
import adminApi from "./admin/router.js";
import adminEnv from "./admin/config/env.js";
import authenticateStaff from "./admin/middleware/authenticate.js";


// Routes
import authRoutes from "./routes/auth.routes.js";
import userRoutes from "./routes/user.routes.js";
import buyerRoutes from "./routes/buyer.routes.js";
import sellerRoutes from "./routes/seller.routes.js";
import adminSellerRoutes from "./routes/admin-seller.routes.js";
import categoryRoutes from "./routes/category.routes.js";
import productRoutes from "./routes/product.routes.js";
import wishlistRoutes from "./routes/wishlist.routes.js";
import cartRoutes from "./routes/cart.routes.js";
import chatRoutes from "./routes/chat.routes.js";

import {
  apiLimiter
} from "./middleware/rateLimit.middleware.js";

import {
  csrfProtection
} from "./middleware/csrf.middleware.js";

import {
  notFound,
  errorHandler
} from "./middleware/error.middleware.js";

const app = express();

app.disable("x-powered-by");

app.use(helmet());
app.use(cookieParser());

app.get("/health", (req, res) => res.json({ success: true, status: "ok" }));

app.use("/api/admin", (req, res, next) => {
  // The marketplace seller review page uses a cursor and a marketplace session.
  if (/^\/sellers\/[^/]+\/verification\/?$/i.test(req.path)
      && ["PATCH", "OPTIONS"].includes(req.method)) {
    return next();
  }

  if (/^\/sellers\/?$/i.test(req.path)
      && ["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    const query = req.query;
    if (Object.hasOwn(query, "after")) return next();

    const origin = req.get("Origin");
    if (req.method === "OPTIONS" && isTrustedFrontendOrigin(origin) && !adminEnv.adminOrigins.includes(origin)) {
      return next();
    }

    const staffList = req.get("X-Admin-Request") === "1"
      || ["page", "limit", "q"].some((key) => Object.hasOwn(query, key));
    if (!staffList && req.cookies.access_token && !authenticateStaff.readToken(req)) return next();
  }

  return adminApi(req, res, next);
});

app.use(
  cors({
    origin: allowFrontendCors,
    credentials: true,

    methods: [
      "GET",
      "POST",
      "PUT",
      "PATCH",
      "DELETE",
      "OPTIONS"
    ],

    allowedHeaders: ["Content-Type"]
  })
);

app.use(express.json({ limit: "200kb" }));

const serveProductImages = express.static(productImageDirectory, {
  index: false,
  redirect: false,
  setHeaders(res) {
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  },
});
app.use("/api" + PRODUCT_IMAGE_PATH, (req, res, next) => {
  if (!/^\/[a-f0-9-]{36}\.(jpg|png|webp)$/.test(req.path)) return next();
  return serveProductImages(req, res, next);
});

app.use("/api", apiLimiter);
app.use("/api", csrfProtection);

// Home API
app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Welcome to NayaPurana API"
  });
});

// Health check
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "Server running successfully"
  });
});

// API routes
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/buyers", buyerRoutes);
app.use("/api/sellers", sellerRoutes);
app.use("/api/admin/sellers", adminSellerRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/products", productRoutes);
app.use("/api/wishlist", wishlistRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/chat", chatRoutes);


// Error handling
app.use(notFound);
app.use(errorHandler);

export default app;
