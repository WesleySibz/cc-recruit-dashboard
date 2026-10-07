<?php
// Copy this file to config.php and fill in the MySQL details from
// Hostinger hPanel → Databases → MySQL Databases.
return [
    'db_driver' => 'mysql',            // 'mysql' on Hostinger, 'sqlite' for local testing
    'db_host'   => 'localhost',
    'db_name'   => 'u000000000_recruit',
    'db_user'   => 'u000000000_recruit',
    'db_pass'   => 'CHANGE-ME',
    'sqlite_path' => __DIR__ . '/storage/local.sqlite',

    // Where uploaded CVs are kept. Best: a folder OUTSIDE public_html, e.g.
    // '/home/u000000000/recruit_files'. The default below is blocked from the web by .htaccess.
    'storage_dir' => __DIR__ . '/storage/files',

    'max_upload_mb' => 8,
    'session_hours' => 8,
];
