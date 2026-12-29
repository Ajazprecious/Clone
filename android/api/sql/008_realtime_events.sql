CREATE OR REPLACE FUNCTION notify_fooda_realtime_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  change_type text;
  entity_name text;
BEGIN
  IF TG_TABLE_NAME = 'orders' THEN
    change_type := 'orders';
  ELSIF TG_TABLE_NAME = 'entity_records' THEN
    entity_name := CASE WHEN TG_OP = 'DELETE' THEN OLD.entity_type ELSE NEW.entity_type END;
    change_type := CASE
      WHEN entity_name = 'Rider' THEN 'riders'
      WHEN entity_name IN (
        'Restaurant',
        'MenuItem',
        'MenuCategory',
        'Chef',
        'Drink',
        'PromoBanner',
        'PromoCode',
        'PlatformSettings'
      ) THEN 'catalog'
      ELSE NULL
    END;
  END IF;

  IF change_type IS NOT NULL THEN
    PERFORM pg_notify(
      'fooda_updates',
      json_build_object('type', change_type)::text
    );
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS orders_realtime_change ON orders;
CREATE TRIGGER orders_realtime_change
AFTER INSERT OR UPDATE OR DELETE ON orders
FOR EACH ROW EXECUTE FUNCTION notify_fooda_realtime_change();

DROP TRIGGER IF EXISTS entity_records_realtime_change ON entity_records;
CREATE TRIGGER entity_records_realtime_change
AFTER INSERT OR UPDATE OR DELETE ON entity_records
FOR EACH ROW EXECUTE FUNCTION notify_fooda_realtime_change();
