# Contrato de API — SeeU

Auth: `Authorization: Bearer <token>` (o `?token=` en WebSocket). Estudiante usa su token; el panel usa `STAFF_TOKEN`.

## Estudiante

Demo (`DEMO_MODE=1`): `POST /api/demo/student` → `{token}` crea un estudiante de prueba vinculado a "Orientación (demo)".

| Método | Ruta | Cuerpo | Respuesta |
|---|---|---|---|
| POST | `/api/students/me/consent` | `{accepted: boolean}` | `{consent}` |
| POST | `/api/sessions` | — | `{sessionId, opensToday}` · 403 `consent_required` |
| POST | `/api/sessions/:id/close` | — | `{ok}` |
| GET | `/api/students/me` | — | `{alias, consent}` |
| POST | `/api/students/me/help-request` | `{sessionId?}` | `{ok, notified}` · alerta `alto` con razón `student_request`, sin contenido del chat |
| POST | `/api/checkins` | `{mood: "bien"\|"regular"\|"mal"\|"crisis", sessionId?}` | `{ok, showSupport}` |

### WebSocket `/ws/chat?sessionId=…&token=…`

Cliente → servidor
```jsonc
{"type":"message","text":"...","compose":{"durationMs":42000,"deletions":15,"keystrokes":90}}
{"type":"checkin","mood":"mal"}
{"type":"checkin_dismiss"}
```
`compose` es la telemetría de escritura del mensaje (tiempo desde la primera tecla, caracteres borrados, teclas totales). **No** enviar el texto borrado.

Servidor → cliente
```jsonc
{"type":"checkin_prompt","question":"¿Cómo vienes hoy?","options":[{"mood":"bien","label":"Bien","icon":"🙂"}, ...],"optional":true}
{"type":"assistant_start"} {"type":"delta","text":"..."} {"type":"assistant_end"}
{"type":"resources","items":[{"name":"...","contact":"*4141","note":"..."}]}
{"type":"checkin_ack"} {"type":"error","code":"..."}
```
El puntaje de riesgo nunca se envía al estudiante.

## Establecimiento (staff)

| Método | Ruta | Notas |
|---|---|---|
| POST | `/api/institutions` | `{name}` |
| POST | `/api/tutors` | `{institutionId, name, role: tutor\|orientador\|psicologo\|apoderado, contact?}` |
| POST | `/api/students` | `{institutionId, alias, tutorIds[]}` → `{id, token}` |
| GET | `/api/dashboard?institutionId=` | último nivel por estudiante, alertas abiertas |
| GET | `/api/students/:id/risk?days=7` | historial de puntajes (sin texto), check-ins, sesiones |
| GET | `/api/alerts?status=open` | alertas con razones y extracto (≤ 48 h) |
| PATCH | `/api/alerts/:id` | `{status: acknowledged\|resolved, handledBy?}` |

WebSocket `/ws/staff?token=…` → `{"type":"alert","alert":{level, score, reasons[], excerpt, tutors[], ...}}` en tiempo real. Mismo payload se envía por POST a `ALERT_WEBHOOK_URL` (`{"type":"seeu.alert", alert}`).

Códigos de `reasons`: `keyword_trigger`, `text:<categoría>`, `checkin:<mood>`, `night_session`, `message_burst`, `long_session`, `retry_after_short_reply`, `long_compose`, `heavy_deletion`, `length_spike`, `frequent_opens`.
