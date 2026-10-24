WITH ranked_shipments AS (
  SELECT
    shipment.id,
    'Chuyến '
      || LPAD(ROW_NUMBER() OVER (
        PARTITION BY shipment.project_id
        ORDER BY shipment.created_at, shipment.id
      )::text, 2, '0')
      || '-'
      || project.project_code AS normalized_code
  FROM asset_shipments AS shipment
  JOIN projects AS project ON project.id = shipment.project_id
  WHERE COALESCE(BTRIM(project.project_code), '') <> ''
)
UPDATE asset_shipments AS shipment
SET shipment_code = ranked.normalized_code
FROM ranked_shipments AS ranked
WHERE shipment.id = ranked.id
  AND shipment.shipment_code IS DISTINCT FROM ranked.normalized_code;
