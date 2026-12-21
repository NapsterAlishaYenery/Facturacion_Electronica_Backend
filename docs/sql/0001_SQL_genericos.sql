-- Database: facturacion_electronica

-- DROP DATABASE IF EXISTS facturacion_electronica;

CREATE DATABASE facturacion_electronica
    WITH
    OWNER = postgres
    ENCODING = 'UTF8'
    LC_COLLATE = 'Spanish_Dominican Republic.1252'
    LC_CTYPE = 'Spanish_Dominican Republic.1252'
    LOCALE_PROVIDER = 'libc'
    TABLESPACE = pg_default
    CONNECTION LIMIT = -1
    IS_TEMPLATE = False;

COMMENT ON DATABASE facturacion_electronica
    IS 'BD para sistema de facturación electrónica DGII';

ALTER DATABASE facturacion_electronica
    SET "TimeZone" TO 'UTC';


	-- 1. Ver la zona horaria activa de la sesión y del servidor
SHOW TIME ZONE;

-- 2. Ver cómo está configurada en postgresql.conf
SELECT name, setting, source
FROM pg_settings
WHERE name IN ('TimeZone', 'log_timezone', 'datestyle');




-- Ver todas las tablas del esquema public
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_type = 'BASE TABLE'
ORDER BY table_name;

-- Ver todas las columnas de fecha/hora en todo el esquema public
SELECT
  table_name,
  column_name,
  data_type
FROM information_schema.columns
WHERE table_schema = 'public'
  AND data_type IN (
    'date',
    'timestamp without time zone',
    'timestamp with time zone',
    'time without time zone',
    'time with time zone'
  )
ORDER BY table_name, ordinal_position;