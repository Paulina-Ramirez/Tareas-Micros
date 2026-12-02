(() => {
  const $ = s => document.querySelector(s);
  const state = { user:null, role:"Miembro", view:"overview", projects:[], tasks:[], notifications:[], online:[], ws:null, heartbeat:null, refreshTimer:null };
  const roleNames = {Admin:"Administrador", Lider:"Líder", Miembro:"Miembro"};
  const viewNames = {overview:"Resumen",projects:"Proyectos",tasks:"Tareas",notifications:"Notificaciones",team:"Presencia del equipo"};
  const statuses = ["Pendiente","En Progreso","Completada"];
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const dateText = value => value ? new Date(value).toLocaleDateString("es-MX",{day:"2-digit",month:"short",year:"numeric"}) : "Sin fecha";
  function toast(message, kind="info") { const el=$("#toast"); el.textContent=message; el.className=`toast show ${kind}`; clearTimeout(window.__toastTimer); window.__toastTimer=setTimeout(()=>el.classList.remove("show"),4200); }
  function decodeToken(token) { try { const p=token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/"); return JSON.parse(decodeURIComponent(atob(p).split("").map(c=>"%"+c.charCodeAt(0).toString(16).padStart(2,"0")).join(""))); } catch { return {}; } }
  function authMode(register) {
    const nameField = $("#nameField");
    const nameInput = $("#name");
    const registerNote = $("#registerNote");
    const roleField = $("#roleField");
    const roleSelect = $("#role");

    // Control explícito de visibilidad y validación: nombre y rol solo se usan al registrarse.
    nameField.hidden = !register;
    nameField.style.display = register ? "grid" : "none";
    nameInput.disabled = !register;
    nameInput.required = register;
    registerNote.hidden = !register;
    registerNote.style.display = register ? "block" : "none";
    roleField.hidden = !register;
    roleField.style.display = register ? "grid" : "none";
    roleSelect.disabled = !register;
    roleSelect.required = register;

    $("#password").autocomplete = register ? "new-password" : "current-password";
    $("#authTitle").textContent = register ? "Crea tu cuenta" : "Inicia sesión";
    $("#authEyebrow").textContent = register ? "COMIENZA CON TU EQUIPO" : "BIENVENIDA DE NUEVO";
    $("#authSubtitle").textContent = register
      ? "Registra tus datos para comenzar a trabajar con tu equipo."
      : "Ingresa tus credenciales para continuar.";
    $("#authSwitchText").textContent = register ? "¿Ya tienes cuenta?" : "¿Aún no tienes cuenta?";
    $("#authSwitch").textContent = register ? "Iniciar sesión" : "Crear cuenta";
    $("#authSubmit").innerHTML = register ? "Crear cuenta <span>→</span>" : "Iniciar sesión <span>→</span>";
    $("#authFeedback").hidden = true;
    $("#authForm").dataset.mode = register ? "register" : "login";
  }
  $("#authSwitch").addEventListener("click",()=>authMode($("#authForm").dataset.mode!=="register"));
  $("#authForm").addEventListener("submit", async e=>{
    e.preventDefault(); const register=$("#authForm").dataset.mode==="register";
    const email=$("#email").value.trim().toLowerCase(), password=$("#password").value;
    const payload = register
      ? { nombre: $("#name").value.trim(), email, password, rol: $("#role").value }
      : { email, password };
    if(register&&!payload.nombre) return authError("Escribe tu nombre.");
    const btn=$("#authSubmit"); btn.disabled=true; btn.textContent="Conectando…";
    try {
      const result=register?await api.register(payload):await api.login(payload);
      if(!result?.access_token) throw new Error("La API no devolvió un access_token.");
      localStorage.setItem("taskflow_v5_token",result.access_token);
      const claims=decodeToken(result.access_token);
      if(!claims.id || !claims.rol) throw new Error("El JWT no contiene id y rol. No se puede iniciar una sesión funcional.");
      state.user={id:Number(claims.id),email:claims.sub||email,name:register?payload.nombre:email.split("@")[0]};
      state.role=claims.rol; openApp();
      toast(register?"Cuenta registrada.":"Sesión iniciada.","success");
    } catch(err) { authError(err.message); }
    finally { btn.disabled=false; btn.innerHTML=register?"Crear cuenta <span>→</span>":"Iniciar sesión <span>→</span>"; }
  });
  function authError(message){const el=$("#authFeedback");el.textContent=message;el.hidden=false;}
  function openApp(){
    $("#authView").hidden=true;$("#appView").hidden=false;
    const name=state.user.name||state.user.email, initial=name.charAt(0).toUpperCase();
    $("#profileName").textContent=name;$("#profileRole").textContent=roleNames[state.role]||state.role;
    $("#profileAvatar").textContent=initial;$("#topAvatar").textContent=initial;
    $("#today").textContent=new Intl.DateTimeFormat("es-MX",{weekday:"short",day:"numeric",month:"short"}).format(new Date());
    $("#apiAddress").textContent=APP_CONFIG.API_BASE_URL;$("#footerApi").textContent=APP_CONFIG.API_BASE_URL;
    document.querySelectorAll(".nav-item").forEach(b=>b.addEventListener("click",()=>navigate(b.dataset.view)));
    navigate("overview"); startPresence(); connectWebSocket(); refreshAll();
    state.refreshTimer=setInterval(refreshAll,30000);
  }
  async function logout(){
    if(state.heartbeat) clearInterval(state.heartbeat); if(state.refreshTimer)clearInterval(state.refreshTimer);
    if(state.ws){state.ws.close();state.ws=null;}
    try{await api.offline();}catch(e){console.warn("No se pudo marcar offline:",e.message);}
    localStorage.removeItem("taskflow_v5_token");state.user=null;state.role="Miembro";
    $("#appView").hidden=true;$("#authView").hidden=false;$("#password").value="";authMode(false);
    toast("Sesión cerrada en esta interfaz. El backend aún no implementa blacklist JWT.","info");
  }
  $("#logoutBtn").addEventListener("click",logout);
  $("#mobileMenu").addEventListener("click",()=>$("#sidebar").classList.toggle("open"));
  $("#topNotifications").addEventListener("click",()=>navigate("notifications"));
  function navigate(view){state.view=view;document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.view===view));$("#crumb").textContent=viewNames[view];render();}
  function heading(kicker,title,desc,action=""){return `<div class="page-heading"><div><span class="eyebrow">${kicker}</span><h1>${title}</h1><p>${desc}</p></div>${action}</div>`;}
  function metric(label,value,sub,icon,cls){return `<article class="metric-card"><div class="metric-top"><span>${label}</span><span class="metric-icon ${cls}">${icon}</span></div><strong>${value}</strong><small>${sub}</small></article>`;}
  function empty(title,desc){return `<div class="empty-state"><div class="empty-symbol">✳</div><b>${title}</b><p>${desc}</p></div>`;}
  async function refreshAll(){
    const jobs=[["projects",()=>api.projects()],["tasks",()=>api.tasks()],["notifications",()=>api.notifications(true)],["online",()=>api.onlineUsers()]];
    const results=await Promise.allSettled(jobs.map(j=>j[1]()));
    results.forEach((r,i)=>{if(r.status==="fulfilled")state[jobs[i][0]]=r.value;else console.warn(jobs[i][0],r.reason.message);});
    const failed=results.filter(r=>r.status==="rejected").length;
    $("#connectionLabel").textContent=failed===0?"Servicios conectados":`${failed} módulo(s) con error`;
    $("#connectionLed").className=failed===0?"":"warning";
    updateNotificationDot(); if(state.view==="overview")render(); else if(state.view==="projects")renderProjects(); else if(state.view==="tasks")renderTasks(); else if(state.view==="notifications")renderNotifications(); else if(state.view==="team")renderTeam();
  }
  function updateNotificationDot(){const unread=state.notifications.filter(n=>!n.leida).length;$("#notificationDot").classList.toggle("visible",unread>0);$("#topNotificationDot").classList.toggle("visible",unread>0);}
  function startPresence(){
    const beat=()=>api.heartbeat().catch(e=>console.warn("Heartbeat:",e.message));
    beat();state.heartbeat=setInterval(beat,25000);
  }
  function connectWebSocket(){
    try{
      const url=`${APP_CONFIG.NOTIFICATION_WS_URL}/${state.user.id}?token=${encodeURIComponent(api.token())}`;
      state.ws=new WebSocket(url);
      state.ws.onmessage=async ev=>{try{const msg=JSON.parse(ev.data);if(msg.evento==="conectado")return;toast(msg.mensaje||"Nueva notificación","info");await refreshAll();}catch(e){console.warn(e);}};
      state.ws.onerror=()=>console.warn("WebSocket de notificaciones no disponible; el historial sigue consultándose.");
    }catch(e){console.warn("WebSocket:",e);}
  }
  function render(){if(state.view==="overview")renderOverview();else if(state.view==="projects")renderProjects();else if(state.view==="tasks")renderTasks();else if(state.view==="notifications")renderNotifications();else renderTeam();}
  function renderOverview(){
    const pending=state.tasks.filter(t=>t.estado==="Pendiente").length,progress=state.tasks.filter(t=>t.estado==="En Progreso").length,done=state.tasks.filter(t=>t.estado==="Completada").length;
    $("#content").innerHTML=`${heading("ESPACIO DE TRABAJO",`Hola, ${escapeHtml(state.user.name)} <span class="spark">✳</span>`,"Datos consultados directamente desde los microservicios.",`<button class="btn secondary" id="refreshBtn">Actualizar ↻</button>`)}
    <div class="metric-grid">${metric("Proyectos",state.projects.length,"Visibles según tu rol","▦","violet")}${metric("Tareas pendientes",pending,"Por comenzar","◷","peach")}${metric("En progreso",progress,"En ejecución","↗","blue")}${metric("Equipo en línea",state.online.length,"Presencia en Redis","◎","mint")}</div>
    <div class="two-col"><section class="panel"><div class="panel-head"><div><span class="eyebrow">ACTIVIDAD</span><h2>Mis tareas recientes</h2></div><button class="text-btn" data-go="tasks">Ver todas →</button></div>${state.tasks.length?state.tasks.slice(0,5).map(taskRow).join(""):empty("Aún no hay tareas","Cuando se asignen tareas a tu usuario aparecerán aquí.")}</section>
    <section class="panel"><div class="panel-head"><div><span class="eyebrow">COLABORACIÓN</span><h2>Proyectos</h2></div><button class="text-btn" data-go="projects">Ver todos →</button></div>${state.projects.length?state.projects.slice(0,5).map(p=>`<div class="simple-row"><span class="project-icon">▦</span><div><b>${escapeHtml(p.nombre)}</b><small>Proyecto #${p.id} · Líder ID ${p.id_lider}</small></div></div>`).join(""):empty("Sin proyectos visibles","Crea un proyecto si tu rol lo permite o solicita que te asignen uno.")}</section></div>`;
    $("#refreshBtn").onclick=refreshAll;document.querySelectorAll("[data-go]").forEach(b=>b.onclick=()=>navigate(b.dataset.go));
  }
  function taskRow(t){return `<div class="task-row"><div class="task-main"><b>${escapeHtml(t.titulo)}</b><small>${escapeHtml(t.descripcion||"Sin descripción")} · Proyecto #${t.id_proyecto}</small></div><span class="pill ${statusClass(t.estado)}">${escapeHtml(t.estado)}</span></div>`;}
  function statusClass(s){return s==="Completada"?"done":s==="En Progreso"?"progress":"pending";}
  function renderProjects(){
    const canCreate=["Admin","Lider"].includes(state.role);
    const action=canCreate?`<button class="btn primary" id="newProjectBtn">＋ Nuevo proyecto</button>`:"";
    $("#content").innerHTML=`${heading("ORGANIZACIÓN","Proyectos","Proyectos visibles según los permisos de tu cuenta.",action)}
    <section class="panel">${state.projects.length?`<div class="project-grid">${state.projects.map(p=>`<article class="project-card"><div class="project-card-icon">▦</div><span class="eyebrow">PROYECTO #${p.id}</span><h3>${escapeHtml(p.nombre)}</h3><p>Líder asignado · ID ${p.id_lider}</p><div class="project-card-foot"><span>${state.tasks.filter(t=>t.id_proyecto===p.id).length} tareas cargadas</span><button class="text-btn" data-project="${p.id}">Ver tareas →</button>${canCreate?`<button class="text-btn" data-manage-project="${p.id}">Integrantes</button>`:""}</div></article>`).join("")}</div>`:empty("Todavía no hay proyectos","Los proyectos creados o asignados a tu usuario aparecerán aquí.")}</section>`;
    $("#newProjectBtn")?.addEventListener("click",projectDialog);
    document.querySelectorAll("[data-project]").forEach(b=>b.onclick=()=>{navigate("tasks");$("#taskProjectFilter").value=b.dataset.project;renderTasks();});
    document.querySelectorAll("[data-manage-project]").forEach(b=>b.onclick=()=>manageProjectMembers(Number(b.dataset.manageProject)));
  }
  function projectDialog(){
    const admin=state.role==="Admin";
    showModal("Nuevo proyecto",`<form id="projectForm" class="modal-form"><label>Nombre del proyecto<input name="nombre" required maxlength="150" placeholder="Ej. Plataforma de inventario"></label>${admin?`<label>ID del líder<input name="id_lider" type="number" min="1" required placeholder="ID numérico del usuario líder"></label>`:""}<p class="form-help">${admin?"El backend exige indicar el ID de un usuario con rol Líder.":"El proyecto se creará asignándote como líder."}</p><button class="btn primary full">Crear proyecto</button></form>`);
    $("#projectForm").onsubmit=async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),body={nombre:fd.get("nombre").trim()};if(admin)body.id_lider=Number(fd.get("id_lider"));try{await api.createProject(body);closeModal();toast("Proyecto creado en PostgreSQL.","success");await refreshAll();}catch(err){toast(err.message,"error");}};
  }
  async function manageProjectMembers(projectId){
    const project=state.projects.find(p=>p.id===projectId); if(!project)return;
    try{
      const [members,available]=await Promise.all([api.projectMembers(projectId),api.availableProjectUsers(projectId)]);
      const memberRows=members.map(m=>`<div class="simple-row"><div><b>${escapeHtml(m.nombre)}</b><small>${escapeHtml(roleNames[m.rol]||m.rol)} · ${escapeHtml(m.email)}</small></div>${m.id_usuario!==project.id_lider?`<button class="text-btn danger-text" data-remove-member="${m.id_usuario}">Retirar</button>`:`<span class="pill">Líder</span>`}</div>`).join("");
      showModal(`Integrantes · ${escapeHtml(project.nombre)}`,`<div class="modal-form"><div>${memberRows||empty("Sin integrantes","Agrega usuarios al proyecto.")}</div><form id="addMemberForm"><label>Agregar integrante<select name="id_usuario" required><option value="">Selecciona un miembro</option>${available.map(u=>`<option value="${u.id}">${escapeHtml(u.nombre)} · ${escapeHtml(u.email)}</option>`).join("")}</select></label><button class="btn primary full" ${available.length?"":"disabled"}>Agregar integrante</button></form><p class="form-help">Solo se muestran usuarios con rol Miembro que todavía no pertenecen al proyecto.</p></div>`);
      $("#addMemberForm").onsubmit=async e=>{e.preventDefault();const id=Number(new FormData(e.currentTarget).get("id_usuario"));try{await api.addProjectMember(projectId,id);toast("Integrante agregado.","success");await manageProjectMembers(projectId);await refreshAll();}catch(err){toast(err.message,"error");}};
      document.querySelectorAll("[data-remove-member]").forEach(b=>b.onclick=async()=>{if(!confirm("¿Retirar a este integrante del proyecto?"))return;try{await api.removeProjectMember(projectId,Number(b.dataset.removeMember));toast("Integrante retirado.","success");await manageProjectMembers(projectId);await refreshAll();}catch(err){toast(err.message,"error");}});
    }catch(err){toast(err.message,"error");}
  }
  async function memberOptions(projectId, selectedId=""){
    if(!projectId)return `<option value="">Primero selecciona un proyecto</option>`;
    const members=await api.projectMembers(projectId);
    return `<option value="">Selecciona un integrante</option>${members.map(m=>`<option value="${m.id_usuario}" ${Number(selectedId)===m.id_usuario?"selected":""}>${escapeHtml(m.nombre)} · ${escapeHtml(roleNames[m.rol]||m.rol)}</option>`).join("")}`;
  }
  function toLocalDateTime(value){if(!value)return "";const d=new Date(value);const offset=d.getTimezoneOffset()*60000;return new Date(d.getTime()-offset).toISOString().slice(0,16);}
  function renderTasks(){
    const projectOptions=state.projects.map(p=>`<option value="${p.id}">${escapeHtml(p.nombre)}</option>`).join("");
    const canManage=["Admin","Lider"].includes(state.role);
    $("#content").innerHTML=`${heading("SEGUIMIENTO","Tareas","Consulta, actualiza y administra las tareas de tus proyectos.",canManage?`<button class="btn primary" id="newTaskBtn">＋ Nueva tarea</button>`:"")}
    <div class="toolbar"><label>Filtrar por proyecto<select id="taskProjectFilter"><option value="">Todos mis proyectos</option>${projectOptions}</select></label><button id="reloadTasks" class="btn secondary">Actualizar ↻</button></div>
    <section class="panel">${state.tasks.length?`<div class="table-wrap"><table><thead><tr><th>Tarea</th><th>Proyecto</th><th>Asignado a</th><th>Vencimiento</th><th>Estado</th><th>Acción</th></tr></thead><tbody id="taskTable">${state.tasks.map(t=>`<tr><td><b>${escapeHtml(t.titulo)}</b><small>${escapeHtml(t.descripcion||"Sin descripción")}</small></td><td>#${t.id_proyecto}</td><td>#${t.id_asignado}</td><td>${dateText(t.fecha_vencimiento)}</td><td>${canManage?`<select class="state-select" data-task="${t.id}">${statuses.map(s=>`<option ${s===t.estado?"selected":""}>${s}</option>`).join("")}</select>`:`<span class="pill ${statusClass(t.estado)}">${escapeHtml(t.estado)}</span>`}</td><td>${canManage?`<button class="text-btn" data-edit-task="${t.id}">Editar</button> <button class="text-btn danger-text" data-delete-task="${t.id}">Eliminar</button>`:`<select class="state-select" data-task="${t.id}">${statuses.map(s=>`<option ${s===t.estado?"selected":""}>${s}</option>`).join("")}</select>`}</td></tr>`).join("")}</tbody></table></div>`:empty("No hay tareas para mostrar","Las tareas disponibles para tu rol aparecerán aquí.")}</section>
    <p class="form-help">${canManage?"Los cambios de asignación y fecha generan actualización de datos y caché.":"Puedes actualizar el estado de las tareas que tienes asignadas."}</p>`;
    $("#reloadTasks").onclick=async()=>{try{state.tasks=await api.tasks($("#taskProjectFilter").value?{id_proyecto:$("#taskProjectFilter").value}:{});renderTasks();}catch(e){toast(e.message,"error");}};
    $("#taskProjectFilter").onchange=$("#reloadTasks").onclick;
    $("#newTaskBtn")?.addEventListener("click",taskDialog);
    document.querySelectorAll("[data-task]").forEach(sel=>sel.onchange=async()=>{sel.disabled=true;try{await api.updateTaskState(sel.dataset.task,sel.value);toast("Estado actualizado.","success");await refreshAll();}catch(e){toast(e.message,"error");sel.disabled=false;}});
    document.querySelectorAll("[data-edit-task]").forEach(b=>b.onclick=()=>editTaskDialog(state.tasks.find(t=>t.id===Number(b.dataset.editTask))));
    document.querySelectorAll("[data-delete-task]").forEach(b=>b.onclick=async()=>{
      const task=state.tasks.find(t=>t.id===Number(b.dataset.deleteTask));
      if(!task || !confirm(`¿Eliminar definitivamente la tarea "${task.titulo}"?`)) return;
      b.disabled=true;try{await api.deleteTask(task.id);toast("Tarea eliminada.","success");await refreshAll();}catch(e){toast(e.message,"error");b.disabled=false;}
    });
  }
  function taskDialog(){
    showModal("Crear y asignar tarea",`<form id="taskForm" class="modal-form"><label>Título<input name="titulo" required maxlength="200"></label><label>Descripción<textarea name="descripcion" rows="3"></textarea></label><label>Proyecto<select name="id_proyecto" required><option value="">Selecciona un proyecto</option>${state.projects.map(p=>`<option value="${p.id}">${escapeHtml(p.nombre)}</option>`).join("")}</select></label><label>Responsable<select name="id_asignado" required disabled><option value="">Primero selecciona un proyecto</option></select></label><label>Fecha y hora de vencimiento<input name="fecha_vencimiento" type="datetime-local"></label><p class="form-help">Solo puedes asignar la tarea a integrantes del proyecto seleccionado.</p><button class="btn primary full">Crear tarea</button></form>`);
    const form=$("#taskForm");
    form.elements.id_proyecto.onchange=async()=>{const sel=form.elements.id_asignado;sel.disabled=true;try{sel.innerHTML=await memberOptions(Number(form.elements.id_proyecto.value));sel.disabled=!form.elements.id_proyecto.value||sel.options.length<=1;}catch(e){toast(e.message,"error");}};
    form.onsubmit=async e=>{e.preventDefault();const fd=new FormData(form),body={titulo:fd.get("titulo").trim(),descripcion:fd.get("descripcion").trim()||null,id_proyecto:Number(fd.get("id_proyecto")),id_asignado:Number(fd.get("id_asignado"))};if(fd.get("fecha_vencimiento"))body.fecha_vencimiento=new Date(fd.get("fecha_vencimiento")).toISOString();try{await api.createTask(body);closeModal();toast("Tarea creada y asignada.","success");await refreshAll();}catch(err){toast(err.message,"error");}};
  }
  async function editTaskDialog(task){
    if(!task)return;
    try{
      const options=await memberOptions(task.id_proyecto,task.id_asignado);
      showModal("Editar tarea",`<form id="editTaskForm" class="modal-form"><label>Título<input name="titulo" required maxlength="200" value="${escapeHtml(task.titulo)}"></label><label>Descripción<textarea name="descripcion" rows="3">${escapeHtml(task.descripcion||"")}</textarea></label><label>Responsable<select name="id_asignado" required>${options}</select></label><label>Fecha y hora de vencimiento<input name="fecha_vencimiento" type="datetime-local" value="${toLocalDateTime(task.fecha_vencimiento)}"></label><p class="form-help">Solo puedes elegir integrantes actuales del proyecto.</p><button class="btn primary full">Guardar cambios</button></form>`);
      $("#editTaskForm").onsubmit=async e=>{e.preventDefault();const fd=new FormData(e.currentTarget),body={titulo:fd.get("titulo").trim(),descripcion:fd.get("descripcion").trim()||null,id_asignado:Number(fd.get("id_asignado")),fecha_vencimiento:fd.get("fecha_vencimiento")?new Date(fd.get("fecha_vencimiento")).toISOString():null};try{await api.updateTask(task.id,body);closeModal();toast("Tarea actualizada.","success");await refreshAll();}catch(err){toast(err.message,"error");}};
    }catch(err){toast(err.message,"error");}
  }
  function renderNotifications(){
    const unread=state.notifications.filter(n=>!n.leida).length;
    $("#content").innerHTML=`${heading("CENTRO DE AVISOS","Notificaciones",`${unread} sin leer · Historial persistido en PostgreSQL`,`<button class="btn secondary" id="reloadNotifications">Actualizar ↻</button>`)}
    <section class="panel">${state.notifications.length?state.notifications.map(n=>`<article class="notification-row ${n.leida?"read":""}"><div class="notification-icon">♧</div><div class="notification-copy"><b>${escapeHtml(n.mensaje)}</b><small>${dateText(n.fecha_creacion)} · ${n.leida?"Leída":"Sin leer"}</small></div>${!n.leida?`<button class="text-btn" data-read="${n.id}">Marcar leída</button>`:"<span class='read-label'>Leída ✓</span>"}</article>`).join(""):empty("Todo al día","No tienes notificaciones registradas.")}</section>`;
    $("#reloadNotifications").onclick=refreshAll;document.querySelectorAll("[data-read]").forEach(b=>b.onclick=async()=>{b.disabled=true;try{await api.markNotificationRead(b.dataset.read);toast("Notificación marcada como leída.","success");await refreshAll();}catch(e){toast(e.message,"error");b.disabled=false;}});
  }
  function renderTeam(){
    $("#content").innerHTML=`${heading("COLABORACIÓN","Presencia del equipo","Usuarios conectados actualmente según el estado almacenado en Redis.",`<button class="btn secondary" id="refreshTeam">Actualizar ↻</button>`)}
    <div class="metric-grid">${metric("Usuarios en línea",state.online.length,"Presencia activa","◎","mint")}${metric("Tu ID",state.user.id,"Identificador del JWT","#","violet")}${metric("Tu rol",roleNames[state.role]||state.role,"Rol autenticado","♙","blue")}${metric("Heartbeat","25 s","Renovación automática","↻","peach")}</div>
    <section class="panel"><div class="panel-head"><div><span class="eyebrow">ESTADO EN TIEMPO REAL</span><h2>Equipo conectado</h2></div><span class="pill online">● En línea</span></div>${state.online.length?state.online.map(u=>`<div class="simple-row"><div class="avatar mini">${String(u.id_usuario).slice(0,1)}</div><div><b>Usuario #${u.id_usuario}</b><small>${escapeHtml(u.rol||"Rol no informado")} · Actividad: ${escapeHtml(u.ultima_actividad||"—")}</small></div><span class="online-label">En línea</span></div>`).join(""):empty("No hay usuarios en línea","La presencia se registra mediante heartbeat o conexión WebSocket.")}</section>
    <p class="form-help">La lista de presencia no incluye nombres ni correos porque el backend no ofrece un endpoint de directorio de usuarios.</p>`;
    $("#refreshTeam").onclick=refreshAll;
  }
  function showModal(title,body){closeModal();const wrap=document.createElement("div");wrap.id="modalLayer";wrap.className="modal-layer";wrap.innerHTML=`<div class="modal"><div class="modal-head"><h2>${title}</h2><button class="icon-btn" id="modalClose">×</button></div>${body}</div>`;document.body.append(wrap);$("#modalClose").onclick=closeModal;wrap.addEventListener("click",e=>{if(e.target===wrap)closeModal();});}
  function closeModal(){$("#modalLayer")?.remove();}
  async function restoreSession(){
    const token=api.token();if(!token)return;
    const claims=decodeToken(token);if(!claims.id||!claims.rol){localStorage.removeItem("taskflow_v5_token");return;}
    state.user={id:Number(claims.id),email:claims.sub||"usuario",name:(claims.sub||"usuario").split("@")[0]};state.role=claims.rol;
    openApp();
  }
  $("#apiAddress").textContent=APP_CONFIG.API_BASE_URL;$("#footerApi").textContent=APP_CONFIG.API_BASE_URL;
  // La aplicación siempre inicia en modo login; "Crear cuenta" cambia al formulario de registro.
  authMode(false);
  restoreSession();
})();