#!/bin/sh
# Run only from a throwaway copy of the explicitly listed fixture files.
set -eu
cd "$(dirname "$0")/.."
name="bale-test-$$"
cleanup() {
  docker rm -fv "$name-web" "$name-db" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT
docker network create --internal "$name" >/dev/null
docker run -d --name "$name-db" --network "$name" --network-alias db -e MARIADB_ALLOW_EMPTY_ROOT_PASSWORD=1 -e MARIADB_DATABASE=fixture mariadb:11.4 >/dev/null
docker run -d --name "$name-web" --network "$name" --entrypoint sleep -e EMCORE_DB_DSN='mysql:host=db;dbname=fixture;charset=utf8mb4' -e EMCORE_DB_USER=root -e EMCORE_BALE_NAME=fixture_bot -e EMCORE_BALE_SERVICE_KEY=fixture-012345678901234567890123456789 wordpress:php8.3-apache 600 >/dev/null
for f in emcore_api/_bootstrap.php emcore_api/_audit.php emcore_api/_module_permissions.php emcore_api/_notification_policy.php emcore_api/emcore_notification_admin.php emcore_api/emcore_bale.php emcore_api/_minutes_domain.php emcore_api/_reminder_clock.php emcore_api/_reminder_engine.php emcore_api/emcore_reminders.php tools/bale_router.php tools/bale_test.php tools/reminders_test.php tools/followups_test.php emcore_api/_followups.php emcore_api/_followup_bale.php; do
  docker cp "$f" "$name-web:/tmp/"
done
docker exec "$name-web" sh -ec 'docker-php-ext-install -j2 pdo_mysql >/tmp/install.log 2>&1 || { tail /tmp/install.log; exit 1; }; php -l /tmp/emcore_bale.php'
docker exec "$name-db" healthcheck.sh --connect --innodb_initialized
docker exec "$name-db" mariadb fixture -e "CREATE TABLE USERS (USR_UID CHAR(32) PRIMARY KEY, USR_STATUS VARCHAR(10), USR_USERNAME TEXT, USR_FIRSTNAME TEXT, USR_LASTNAME TEXT, USR_ROLE TEXT) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; INSERT INTO USERS (USR_UID,USR_STATUS) VALUES(REPEAT('a',32),'ACTIVE'),(REPEAT('b',32),'ACTIVE'),(REPEAT('c',32),'INACTIVE');"
for f in database/migrations/001*sql database/migrations/002*sql database/migrations/041*sql database/migrations/042*sql database/migrations/043*sql database/migrations/044*sql; do
  docker exec -i "$name-db" mariadb fixture < "$f"
done
docker exec -d "$name-web" php -S 127.0.0.1:8181 /tmp/bale_router.php
sleep 1
docker exec "$name-web" php /tmp/bale_test.php
race_tick() {
  docker exec "$name-web" php -r 'require "/tmp/_reminder_engine.php"; restore_exception_handler(); emcore_db()->beginTransaction(); rm_tick(); usleep(300000); emcore_db()->commit();'
}
race_tick &
pid=$!
race_tick
wait "$pid"
docker exec "$name-web" php -r 'require "/tmp/_reminder_engine.php"; restore_exception_handler(); $id=file_get_contents("/tmp/race-id"); if ((int)nt_query("SELECT COUNT(*) FROM emcore_reminder_occurrences WHERE reminder_id=?",$id)->fetchColumn()!==1) exit(1); echo "Concurrent tick passed\n";'
race_finish() {
  docker exec "$name-web" php -r '
    require "/tmp/_reminder_engine.php"; restore_exception_handler();
    $uid=str_repeat($argv[1],32);$id=file_get_contents("/tmp/task-id");
    emcore_db()->beginTransaction();
    try {
      fu_act($uid,["id"=>$id,"rev"=>1,"verb"=>"finish"],$argv[2],bin2hex(random_bytes(16)));
      usleep(300000);emcore_db()->commit();
    } catch (EmcoreHttpException $e) {
      emcore_db()->rollBack();if($e->status!==409)throw $e;
    }' "$1" "$2"
}
race_finish a panel &
pid=$!
race_finish b bale
wait "$pid"
docker exec "$name-web" php -r '
    require "/tmp/_reminder_engine.php";restore_exception_handler();
    $id=file_get_contents("/tmp/task-id");$t=fu_task($id);
    if ($t["state"]!=="done" || (int)nt_query("SELECT COUNT(*) FROM emcore_followup_events WHERE task_id=? AND verb=?", $id,"finish")->fetchColumn()!==1) exit(1);
    echo "Concurrent ANY finish passed\n";'
