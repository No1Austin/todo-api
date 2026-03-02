// server.js
"use strict";

const http = require("http");
const { URL } = require("url");

// In-memory storage
let tasks = [];
let nextId = 1;

function sendJson(res, statusCode, data, headers = {}) {
  const body = data === undefined ? "" : JSON.stringify(data);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*", // optional for local testing
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    ...headers,
  });
  res.end(body);
}

function sendNoContent(res) {
  res.writeHead(204, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end();
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    const MAX = 1_000_000; // 1MB safety limit

    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > MAX) {
        reject({ status: 413, message: "Payload too large" });
        req.destroy();
      }
    });

    req.on("end", () => {
      if (!data) return resolve({}); // allow empty body (useful for PATCH)
      try {
        resolve(JSON.parse(data));
      } catch {
        reject({ status: 400, message: "Invalid JSON" });
      }
    });

    req.on("error", () => reject({ status: 400, message: "Bad request" }));
  });
}

function parseIdFromPath(pathname) {
  // matches /tasks/123
  const match = pathname.match(/^\/tasks\/(\d+)$/);
  return match ? Number(match[1]) : null;
}

function isBoolean(x) {
  return typeof x === "boolean";
}

function isNonEmptyString(x) {
  return typeof x === "string" && x.trim().length > 0;
}

const server = http.createServer(async (req, res) => {
  // Handle preflight for CORS (optional but helpful)
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    });
    return res.end();
  }

  const url = new URL(req.url, `http://${req.headers.host}`);
  const { pathname } = url;

  // Route: /tasks
  if (pathname === "/tasks") {
    if (req.method === "GET") {
      return sendJson(res, 200, tasks);
    }

    if (req.method === "POST") {
      try {
        const body = await readJsonBody(req);

        // Validate title
        if (!isNonEmptyString(body.title)) {
          return sendJson(res, 400, {
            error: "ValidationError",
            message: "title is required and must be a non-empty string",
          });
        }

        // completed optional, default false
        let completed = false;
        if (body.completed !== undefined) {
          if (!isBoolean(body.completed)) {
            return sendJson(res, 400, {
              error: "ValidationError",
              message: "completed must be a boolean if provided",
            });
          }
          completed = body.completed;
        }

        const task = { id: nextId++, title: body.title.trim(), completed };
        tasks.push(task);

        return sendJson(res, 201, task, {
          Location: `/tasks/${task.id}`,
        });
      } catch (err) {
        return sendJson(res, err.status || 500, {
          error: "RequestError",
          message: err.message || "Server error",
        });
      }
    }

    return sendJson(res, 405, {
      error: "MethodNotAllowed",
      message: "Use GET or POST on /tasks",
    });
  }

  // Route: /tasks/:id
  const id = parseIdFromPath(pathname);
  if (id !== null) {
    const idx = tasks.findIndex((t) => t.id === id);
    const existing = idx >= 0 ? tasks[idx] : null;

    if (req.method === "GET") {
      if (!existing) {
        return sendJson(res, 404, { error: "NotFound", message: "Task not found" });
      }
      return sendJson(res, 200, existing);
    }

    if (req.method === "DELETE") {
      if (!existing) {
        return sendJson(res, 404, { error: "NotFound", message: "Task not found" });
      }
      tasks.splice(idx, 1);
      return sendNoContent(res); // 204
    }

    if (req.method === "PUT") {
      // Replace/update both fields (title required)
      if (!existing) {
        return sendJson(res, 404, { error: "NotFound", message: "Task not found" });
      }
      try {
        const body = await readJsonBody(req);

        if (!isNonEmptyString(body.title)) {
          return sendJson(res, 400, {
            error: "ValidationError",
            message: "title is required and must be a non-empty string",
          });
        }

        let completed = false;
        if (body.completed !== undefined) {
          if (!isBoolean(body.completed)) {
            return sendJson(res, 400, {
              error: "ValidationError",
              message: "completed must be a boolean if provided",
            });
          }
          completed = body.completed;
        }

        const updated = { id, title: body.title.trim(), completed };
        tasks[idx] = updated;
        return sendJson(res, 200, updated);
      } catch (err) {
        return sendJson(res, err.status || 500, {
          error: "RequestError",
          message: err.message || "Server error",
        });
      }
    }

    if (req.method === "PATCH") {
      // Partial update (title optional, completed optional)
      if (!existing) {
        return sendJson(res, 404, { error: "NotFound", message: "Task not found" });
      }
      try {
        const body = await readJsonBody(req);

        if (body.title !== undefined && !isNonEmptyString(body.title)) {
          return sendJson(res, 400, {
            error: "ValidationError",
            message: "title must be a non-empty string if provided",
          });
        }
        if (body.completed !== undefined && !isBoolean(body.completed)) {
          return sendJson(res, 400, {
            error: "ValidationError",
            message: "completed must be a boolean if provided",
          });
        }

        const updated = {
          ...existing,
          ...(body.title !== undefined ? { title: body.title.trim() } : {}),
          ...(body.completed !== undefined ? { completed: body.completed } : {}),
        };

        tasks[idx] = updated;
        return sendJson(res, 200, updated);
      } catch (err) {
        return sendJson(res, err.status || 500, {
          error: "RequestError",
          message: err.message || "Server error",
        });
      }
    }

    return sendJson(res, 405, {
      error: "MethodNotAllowed",
      message: "Use GET, PUT, PATCH, or DELETE on /tasks/:id",
    });
  }

  // Fallback: 404
  return sendJson(res, 404, { error: "NotFound", message: "Route not found" });
});

// Start server
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`To-Do API running on http://localhost:${PORT}`);
});