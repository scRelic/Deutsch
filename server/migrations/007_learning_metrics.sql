ALTER TABLE sync_records DROP CONSTRAINT sync_records_kind_check;
ALTER TABLE sync_records ADD CONSTRAINT sync_records_kind_check
  CHECK (kind IN ('word', 'review', 'schedule', 'training', 'limit', 'pack', 'activity', 'goals', 'learningTime'));
