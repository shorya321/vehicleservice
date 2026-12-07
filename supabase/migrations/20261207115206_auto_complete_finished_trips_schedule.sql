-- Run auto_complete_finished_trips at minute 17 of every hour. See migration
-- auto_complete_finished_trips for what it does. Stop with:
--   select cron.unschedule('auto-complete-finished-trips');
select cron.schedule(
  'auto-complete-finished-trips',
  '17 * * * *',
  'select public.auto_complete_finished_trips()'
);
