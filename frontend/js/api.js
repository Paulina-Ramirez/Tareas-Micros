window.api = {
  token() { return localStorage.getItem("taskflow_v5_token"); },
  async request(path, options = {}, authenticated = true) {
    const headers = { Accept: "application/json", ...(options.headers || {}) };
    if (options.body !== undefined && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
    if (authenticated && this.token()) headers.Authorization = `Bearer ${this.token()}`;
    let response;
    try {
      response = await fetch(`${APP_CONFIG.API_BASE_URL}${path}`, { ...options, headers });
    } catch (e) {
      throw new Error("No se pudo conectar con el API Gateway. Comprueba que Docker esté activo y que el puerto 8100 esté disponible.");
    }
    const raw = await response.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
    if (!response.ok) {
      const detail = data && typeof data === "object" ? (data.detail || data.message) : data;
      const messages = {401:"Sesión no válida o token ausente. Inicia sesión de nuevo.",403:"No tienes permisos para realizar esta operación.",404:"No se encontró el recurso solicitado.",409:"El recurso entra en conflicto con un registro existente.",422:"Los datos enviados no cumplen el formato esperado.",500:"Error interno del servidor. Revisa los registros del microservicio."};
      throw new Error(`${messages[response.status] || `Error HTTP ${response.status}`}${detail ? `: ${detail}` : ""}`);
    }
    return data;
  },
  login: body => api.request("/auth/login", { method:"POST", body:JSON.stringify(body) }, false),
  register: body => api.request("/auth/register", { method:"POST", body:JSON.stringify(body) }, false),
  projects: () => api.request("/projects/"),
  createProject: body => api.request("/projects/", {method:"POST", body:JSON.stringify(body)}),
  projectMembers: id => api.request(`/projects/${id}/members`),
  availableProjectUsers: id => api.request(`/projects/${id}/available-users`),
  addProjectMember: (id, id_usuario) => api.request(`/projects/${id}/members`, {method:"POST", body:JSON.stringify({id_usuario})}),
  removeProjectMember: (id, id_usuario) => api.request(`/projects/${id}/members/${id_usuario}`, {method:"DELETE"}),
  tasks: (params={}) => api.request(`/tasks/${Object.keys(params).length ? `?${new URLSearchParams(params)}` : ""}`),
  createTask: body => api.request("/tasks/", {method:"POST", body:JSON.stringify(body)}),
  updateTask: (id, body) => api.request(`/tasks/${id}`, {method:"PUT", body:JSON.stringify(body)}),
  deleteTask: id => api.request(`/tasks/${id}`, {method:"DELETE"}),
  updateTaskState: (id, estado) => api.request(`/tasks/${id}/estado`, {method:"PUT", body:JSON.stringify({estado})}),
  notifications: (all=false) => api.request(`/notifications/?incluir_leidas=${all}&limite=100`),
  markNotificationRead: id => api.request(`/notifications/${id}/leida`, {method:"PUT"}),
  onlineUsers: () => api.request("/presence/online"),
  heartbeat: () => api.request("/presence/heartbeat", {method:"POST"}),
  offline: () => api.request("/presence/", {method:"DELETE"}),
  health: () => api.request("/", {}, false)
};
