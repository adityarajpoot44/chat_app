import dotenv from "dotenv";
import app from "./app";
import { sequelize } from "./config/database";
import "./models";

dotenv.config();

const port = Number(process.env.PORT ?? 5000);

(async () => {
  try {
    await sequelize.authenticate();
    console.log("Database connected successfully.");

    await import("./config/firebase");
    console.log("Firebase Admin initialized successfully.");

    app.listen(port, () => {
      console.log(`Server is running on http://localhost:${port}`);
    });

  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Application startup failed:", message);
    process.exit(1);
  }
})();
