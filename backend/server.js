const env = require('./config/env');
const app = require('./app');
const connectDB = require('./config/db');
const mongoose = require('mongoose');

async function start() {
  const server = app.listen(env.port, () => {
    console.log(`Acadova API listening on port ${env.port} (${env.nodeEnv})`);
  });

  // Configure HTTP server timeouts to prevent socket drops on long OCR operations
  server.timeout = 300000;         // 5 minutes
  server.headersTimeout = 305000;  // 5 minutes 5 seconds
  server.requestTimeout = 300000;  // 5 minutes
  server.keepAliveTimeout = 65000; // 65 seconds

  try {
    await connectDB();
  } catch (err) {
    console.error(`Could not connect to MongoDB at ${env.mongoUri}: ${err.message}`);
    console.log('Background reconnection scheduled every 5s...');
    let retries = 0;
    const maxRetries = 120; // 10 minutes
    const retryInterval = setInterval(async () => {
      retries++;
      try {
        await connectDB();
        clearInterval(retryInterval);
      } catch {
        if (retries >= maxRetries) {
          console.warn('MongoDB reconnection retry limit reached. Stopping reconnection attempts.');
          clearInterval(retryInterval);
        }
      }
    }, 5000);
  }

  const shutdown = (signal, exitCode = 0) => {
    console.log(`${signal} received, shutting down gracefully...`);
    server.close(async () => {
      try {
        await mongoose.connection.close();
      } catch (closeErr) {
        console.error('Error closing mongoose connection:', closeErr?.message || closeErr);
      }
      process.exit(exitCode);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT', 0));
  process.on('SIGTERM', () => shutdown('SIGTERM', 0));

  // Process-level unhandled rejection logging: prevents Node 15+ abrupt termination
  process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Promise Rejection at:', promise, 'reason:', reason);
  });

  // Process-level uncaught exception handler: logs error and executes controlled shutdown
  process.on('uncaughtException', (err) => {
    console.error('Uncaught Exception thrown:', err);
    shutdown('uncaughtException', 1);
  });
}

start();
