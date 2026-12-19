# Despliegue de Ruleta Navideña

## 1. Backend en Ubuntu VPS (C++14 sin SDL)

1. Copiar la carpeta `backend/` al servidor en `/opt/ruleta/`.
2. Compilar:
   ```bash
   cd /opt/ruleta
   chmod +x build.sh
   ./build.sh
   ```
3. Configurar el servicio `systemd`:
   - Editar `ruleta.service` y cambiar `CAMBIAR_POR_TU_CLAVE_SEGURA` por tu clave real.
   - Instalar y arrancar:
     ```bash
     sudo cp ruleta.service /etc/systemd/system/ruleta.service
     sudo systemctl daemon-reload
     sudo systemctl enable --now ruleta
     sudo systemctl status ruleta
     ```
4. Exponer con HTTPS usando Nginx + Certbot (recomendado porque GitHub Pages carga por HTTPS y el navegador bloquea peticiones HTTP mixtas):
   - Configurar un proxy reverso de tu subdominio (por ejemplo `api.tudominio.com`) hacia el puerto local `8080`.
   - Ejecutar `certbot --nginx` para emitir el certificado SSL.

El estado se guarda automáticamente en `/opt/ruleta/ruleta_state.bin` usando escritura atómica (`.tmp` + `fsync` + `rename`).

## 2. Frontend en GitHub Pages

1. Subir el contenido de la carpeta `frontend/` a un repositorio de GitHub.
2. En **Settings → Pages**, elegir la rama principal y la carpeta raíz (o `/frontend` según cómo subas el repo).
3. En `frontend/config.js`, completar `apiBase` con el dominio HTTPS del backend (o configurarlo directo desde la pestaña **Config** del panel `admin.html`).
4. Abrir `index.html?c=<TOKEN>` para probar un cupón generado desde `admin.html`.
