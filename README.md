# Chequeo diario de ambulancias

App web (PWA) para hacer desde el móvil el chequeo de seguridad de la ambulancia antes de salir de servicio.

- Envía cada chequeo a Google Apps Script, que lo guarda en la hoja `Registro_chequeos_ambulancias`, guarda la firma en Drive y manda el informe por correo.
- La lista de puntos, las ambulancias y los técnicos se configuran en la hoja: la app los lee al abrirse.
- Único archivo que hay que personalizar: `js/config.js` (URL de la aplicación web, termina en `/exec`).
- Al cambiar archivos de la app, sube la versión en `service-worker.js` (`chequeo-amb-v1` › `chequeo-amb-v2`).

Proyecto didáctico de PRL · Certificado SANT0208 Transporte sanitario.
