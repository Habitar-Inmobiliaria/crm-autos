-- Vehículos de MUESTRA para poblar el catálogo de "rally cars" (pedido de sebas, 15 dic 2026).
-- No son carros reales: placas DEM00X, descripción que lo dice y fotos ilustradas
-- marcadas "FOTO DE MUESTRA". Borrar antes de operar con clientes reales:
--   delete from app.vehicles where plate like 'DEM00_' and description like 'VEHÍCULO DE MUESTRA%';
with org as (select m.org_id id, u.id usr
               from app.users u join app.memberships m on m.user_id = u.id and m.role = 'owner'
               join app.organizations o on o.id = m.org_id
              where u.email = 'garaje.devos@gmail.com' and o.display_name ilike 'rally cars'),
d(make, line, plate, yr, cls, color, km, price, zone, feats) as (values
  ('Mazda','3','DEM001',2021,'automovil','Rojo',38000,86000000,'Norte','["Cámara de reversa","Pantalla táctil","Control crucero"]'),
  ('Chevrolet','Onix','DEM002',2022,'automovil','Gris',25000,62000000,'Centro','["Aire acondicionado","Bluetooth","Sensores de parqueo"]'),
  ('Renault','Duster','DEM003',2020,'camioneta','Blanco',52000,64000000,'Sur','["4x2","Aire acondicionado","Rines de lujo"]'),
  ('Toyota','Hilux','DEM004',2019,'pickup','Plata',88000,135000000,'Salida a Calarcá','["4x4","Platón con carpa","Diésel"]'),
  ('Kia','Picanto','DEM005',2023,'automovil','Azul',12000,52000000,'Norte','["Aire acondicionado","Bluetooth","Bajo consumo"]'),
  ('Mazda','CX-5','DEM006',2021,'camioneta','Negro',41000,118000000,'Norte','["AWD","Techo corredizo","Cuero"]')
)
insert into app.vehicles (org_id, responsible_user_id, version_id, plate, model_year, vehicle_class,
  color, mileage_km, price_cop, negotiable, financeable, location_city_code, location_zone,
  features, description, status, visibility)
select org.id, org.usr,
  (select v.id from app.catalog_versions v join app.catalog_lines l on l.id = v.line_id
     join app.catalog_makes m on m.id = l.make_id
    where m.name = d.make and l.name = d.line order by v.is_generic desc limit 1),
  d.plate, d.yr, d.cls, d.color, d.km, d.price, true, true, '63001', d.zone, d.feats::jsonb,
  'VEHÍCULO DE MUESTRA: no está a la venta. Sirve para mostrar cómo se ve el catálogo.',
  'disponible', 'privada'
from d cross join org
on conflict do nothing
returning id, plate;
