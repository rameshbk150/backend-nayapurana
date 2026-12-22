import { z } from "zod";

export const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Please enter your full name.")
    .max(100),

  email: z
    .string()
    .trim()
    .email("Please enter a valid email.")
    .max(254)
    .toLowerCase(),

  phone: z
    .union([
      z.string().regex(/^[0-9]{10}$/),
      z.literal(""),
    ])
    .optional(),

  password: z
    .string()
    .min(15, "Password must contain at least 15 characters.")
    .max(128),

  role: z
    .enum(["customer", "seller"])
    .default("customer"),

  agreeToTerms: z.literal(true),
}).strict();

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .email()
    .max(254)
    .toLowerCase(),

  password: z
    .string()
    .min(1)
    .max(128),

  rememberMe: z
    .boolean()
    .default(false),
}).strict();


export const emailVerificationSchema = z.object({
  token: z.string().min(1, "A verification link is required.").max(2048),
}).strict();

export const updateProfileSchema = z.object({
  name: z.string()
    .trim()
    .min(2, "Enter your full name.")
    .max(100),

  phone: z.union([
    z.string().regex(/^[0-9]{10}$/, "Invalid mobile number."),
    z.literal("")
  ]),

  bio: z.string().trim().max(500),

  location: z.string().trim().max(150),

  address: z.string().trim().max(500),

  city: z.string().trim().max(100),

  state: z.string().trim().max(100),

  pincode: z.union([
    z.string().regex(/^[1-9][0-9]{5}$/, "Invalid PIN code."),
    z.literal("")
  ])
}).strict();