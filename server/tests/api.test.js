const request = require("supertest");
const mongoose = require("mongoose");
const { app, server } = require("../server");
const connectDB = require("../config/db");
const User = require("../models/User");

describe("CollabCode API Integration Tests", () => {
  const testEmail = `ci_test_${Date.now()}@example.com`;
  const testPassword = "TestPassword123!";
  let token = "";

  beforeAll(async () => {
    const uri = process.env.TEST_MONGODB_URI || process.env.MONGODB_URI;
    if (!uri) {
      throw new Error("Set TEST_MONGODB_URI or MONGODB_URI before running tests.");
    }
    if (mongoose.connection.readyState === 0) {
      process.env.MONGODB_URI = uri;
      await connectDB();
    }

    await request(app)
      .post("/api/auth/signup")
      .send({ name: "CI Test User", email: testEmail, password: testPassword });

    const loginRes = await request(app)
      .post("/api/auth/login")
      .send({ email: testEmail, password: testPassword });

    token = loginRes.body?.token || "";
  });

  afterAll(async () => {
    await User.deleteOne({ email: testEmail });
    await mongoose.connection.close();
    if (server && server.listening) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("1. Rejects missing language with 400 and documents /api/run is public", async () => {
    const res = await request(app)
      .post("/api/run")
      .send({ code: "int main(){return 0;}", input: "" });

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/language is required/i);
  });

  it("2. Compiles and executes valid C++ code with stdin", async () => {
    const req = request(app)
      .post("/api/run")
      .send({
        language: "cpp",
        code: `#include <iostream>\nusing namespace std;\nint main(){int a,b;cin>>a>>b;cout<<a+b;return 0;}`,
        input: "10 20",
      });

    if (token) {
      req.set("Authorization", `Bearer ${token}`);
    }

    const res = await req;
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(String(res.body.output || "")).toContain("30");
  });

  it("3. Handles compilation errors cleanly with success: false", async () => {
    const req = request(app)
      .post("/api/run")
      .send({
        language: "cpp",
        code: "int main() { broken syntax }",
        input: "",
      });

    if (token) {
      req.set("Authorization", `Bearer ${token}`);
    }

    const res = await req;
    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toBeTruthy();
  });
});