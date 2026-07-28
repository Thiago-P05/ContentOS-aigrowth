# Crear Plan

Creá un plan de implementación detallado antes de hacer cambios importantes.

## Variables

request: $ARGUMENTS (describí qué querés planificar)

---

## Instrucciones

- **IMPORTANTE:** Estás creando un PLAN, no implementando cambios todavía.
- Investigá el workspace para entender el estado actual antes de proponer cambios.
- Creá el plan en `Proyectos/planes/` con el nombre: `YYYY-MM-DD-{nombre-descriptivo}.md`
- Sé exhaustivo — este plan será ejecutado por `/implementar`.

---

## Fase de Investigación

Antes de escribir el plan:

1. Leé los resúmenes de proyecto relevantes en `Proyectos/`
2. Revisá los workflows activos si el cambio involucra n8n
3. Entendé las dependencias con MySQL, ElevenLabs, WhatsApp u otros servicios

---

## Formato del Plan

```markdown
# Plan: <título descriptivo>

**Creado:** <YYYY-MM-DD>
**Estado:** Borrador
**Proyecto:** <Carlos Paz Hoteles | WhatsMarketing | General>
**Pedido:** <resumen de una línea>

---

## Qué Logra Este Plan

<2-3 oraciones describiendo el resultado final>

## Estado Actual

<Qué existe hoy relacionado con este cambio>

## Cambios Propuestos

<Lista de cambios a alto nivel>

## Tareas Paso a Paso

### Paso 1: <Título>

**Acciones:**
- <acción específica>

---

### Paso 2: <Título>

**Acciones:**
- <acción específica>

---

## Lista de Validación

- [ ] <verificación>
- [ ] <verificación>

## Criterios de Éxito

1. <criterio medible>
2. <criterio medible>
```

---

## Reporte

Después de crear el plan:

1. Resumí qué cubre el plan
2. Listá preguntas abiertas que necesitan respuesta antes de implementar
3. Indicá la ruta completa: `Proyectos/planes/YYYY-MM-DD-{nombre}.md`
4. Recordale al usuario ejecutar `/implementar` para ejecutarlo
