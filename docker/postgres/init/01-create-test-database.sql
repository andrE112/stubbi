-- Runs once, when the database volume is first created.
-- Automated tests use their own database so they never touch development data.
CREATE DATABASE stubbi_test OWNER stubbi;
