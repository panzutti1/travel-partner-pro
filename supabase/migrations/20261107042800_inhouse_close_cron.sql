-- Hourly In-House auto check-out (noon on the departure day). It was scheduled directly on the server;
-- recorded here so a fresh database gets the same job.
SELECT cron.schedule('vx-inhouse-close', '5 * * * *', 'select ops_private.inhouse_close()');
