"use strict";

const REGISTER_TYPES = ["risk", "assumption", "issue", "decision"];

function createProjectRegisterService({ pool, randomUUID, dateText }) {
  if (!pool || typeof pool.query !== "function") {
    throw new Error("project-register requires a database pool");
  }
  if (typeof randomUUID !== "function" || typeof dateText !== "function") {
    throw new Error("project-register requires randomUUID and dateText helpers");
  }

  function toApiRegisterItem(row = {}) {
    return {
      id: row.id,
      projectId: row.project_id,
      itemType: row.item_type,
      title: row.title,
      description: row.description || "",
      ownerId: row.owner_id || "",
      impact: row.impact || "",
      priority: row.priority || "medium",
      dueDate: dateText(row.due_date),
      mitigation: row.mitigation || "",
      status: row.status || "open",
      history: row.history || [],
      createdBy: row.created_by || "",
      updatedBy: row.updated_by || "",
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async function listProjectRegister(projectId, itemType = "") {
    const params = [projectId];
    let where = "project_id = $1";
    if (itemType && REGISTER_TYPES.includes(itemType)) {
      params.push(itemType);
      where += ` AND item_type = $${params.length}`;
    }
    const result = await pool.query(
      `SELECT * FROM project_register_items WHERE ${where} ORDER BY due_date NULLS LAST, created_at DESC`,
      params,
    );
    return result.rows.map(toApiRegisterItem);
  }

  async function upsertProjectRegisterItem(projectId, payload = {}, actor = null) {
    const itemType = String(payload.itemType || payload.item_type || "risk").toLowerCase();
    if (!REGISTER_TYPES.includes(itemType)) {
      const error = new Error("Loại RAID không hợp lệ.");
      error.statusCode = 400;
      throw error;
    }
    if (!String(payload.title || "").trim()) {
      const error = new Error("Thiếu tiêu đề RAID.");
      error.statusCode = 400;
      throw error;
    }
    const id = payload.id || randomUUID();
    const historyEntry = {
      at: new Date().toISOString(),
      by: actor?.id || actor?.username || "",
      status: payload.status || "open",
      note: payload.historyNote || payload.note || "",
    };
    const result = await pool.query(
      `INSERT INTO project_register_items (
         id, project_id, item_type, title, description, owner_id, impact, priority, due_date,
         mitigation, status, history, created_by, updated_by, updated_at
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13,NOW())
       ON CONFLICT (id) DO UPDATE
         SET item_type = EXCLUDED.item_type,
             title = EXCLUDED.title,
             description = EXCLUDED.description,
             owner_id = EXCLUDED.owner_id,
             impact = EXCLUDED.impact,
             priority = EXCLUDED.priority,
             due_date = EXCLUDED.due_date,
             mitigation = EXCLUDED.mitigation,
             status = EXCLUDED.status,
             history = project_register_items.history || EXCLUDED.history,
             updated_by = EXCLUDED.updated_by,
             updated_at = NOW()
       RETURNING *`,
      [
        id,
        projectId,
        itemType,
        String(payload.title || "").trim(),
        payload.description || "",
        payload.ownerId || payload.owner_id || "",
        payload.impact || "",
        payload.priority || "medium",
        payload.dueDate || payload.due_date || null,
        payload.mitigation || "",
        payload.status || "open",
        JSON.stringify([historyEntry]),
        actor?.id || actor?.username || "",
      ],
    );
    return toApiRegisterItem(result.rows[0]);
  }

  return {
    listProjectRegister,
    toApiRegisterItem,
    upsertProjectRegisterItem,
  };
}

module.exports = {
  REGISTER_TYPES,
  createProjectRegisterService,
};
