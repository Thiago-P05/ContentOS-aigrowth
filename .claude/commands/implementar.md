# Implementar

Ejecutá un plan creado por `/crear-plan`.

## Variables

plan_path: $ARGUMENTS (ruta al archivo del plan, ej. `Proyectos/planes/2026-03-17-nombre.md`)

---

## Instrucciones

### Fase 1: Entender el Plan

1. Leé el archivo del plan completamente.
2. Verificá prerequisitos — si hay preguntas abiertas, consultá al usuario antes de continuar.
3. Confirmá que el estado es "Borrador" o "Listo".

### Fase 2: Ejecutar

1. Seguí las tareas paso a paso en orden exacto.
2. Completá cada paso completamente antes de pasar al siguiente.
3. Si algo no puede completarse como está escrito, notá el problema y consultá al usuario.

### Fase 3: Validar

1. Revisá la Lista de Validación del plan.
2. Verificá que los Criterios de Éxito se cumplan.
3. Actualizá los resúmenes de proyecto relevantes si corresponde.

### Fase 4: Actualizar Estado

Cambiá `**Estado:** Borrador` a `**Estado:** Implementado` y agregá al final:

```markdown
## Notas de Implementación

**Implementado:** <YYYY-MM-DD>

### Resumen
<qué se hizo>

### Desviaciones
<ninguna, o listá las desviaciones>
```

---

## Reporte Final

```
## Implementación Completa

### Resumen
- <qué se hizo>

### Archivos Modificados
**Creados:** ...
**Modificados:** ...

### Validación
- [x] <verificación aprobada>

### Desviaciones
<ninguna o lista>
```
