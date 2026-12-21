-- Source 1: Workshop ERP (PostgreSQL 16) -> NP_WORKSHOP_ERP. SYNTHETIC.
CREATE DATASOURCE NP_WORKSHOP_ERP DESCRIBE BY "North Pole Workshop ERP on PostgreSQL 16. SYNTHETIC" OPTIONS (
  jdbcdriver "org.postgresql.Driver",
  jdbcurl "jdbc:postgresql://${NP_PG_HOST}:${NP_PG_INTERNAL_PORT}/${NP_PG_DATABASE}",
  username "${NP_PG_RO_USER}",
  password "${NP_PG_RO_PASSWORD}",
  schema "public");;

REGISTER DATASOURCE TABLE "toy_inventory" FROM NP_WORKSHOP_ERP;;
REGISTER DATASOURCE TABLE "elf_shifts" FROM NP_WORKSHOP_ERP;;
REGISTER DATASOURCE TABLE "build_queues" FROM NP_WORKSHOP_ERP;;

-- Source 2: Regional Post Offices (MySQL 8.4) -> NP_POST_OFFICES. SYNTHETIC.
CREATE DATASOURCE NP_POST_OFFICES DESCRIBE BY "North Pole Regional Post Offices on MySQL 8.4. SYNTHETIC" OPTIONS (
  jdbcdriver "com.mysql.cj.jdbc.Driver",
  jdbcurl "jdbc:mysql://${NP_MYSQL_HOST}:${NP_MYSQL_INTERNAL_PORT}/${NP_MYSQL_DATABASE}?useSSL=false&allowPublicKeyRetrieval=true",
  username "${NP_MYSQL_RO_USER}",
  password "${NP_MYSQL_RO_PASSWORD}");;

REGISTER DATASOURCE TABLE "regional_mail_hubs" FROM NP_POST_OFFICES;;
REGISTER DATASOURCE TABLE "wish_list_intake" FROM NP_POST_OFFICES;;

SELECT COUNT(*) AS toy_inventory FROM NP_WORKSHOP_ERP.toy_inventory;;
SELECT COUNT(*) AS elf_shifts FROM NP_WORKSHOP_ERP.elf_shifts;;
SELECT COUNT(*) AS build_queues FROM NP_WORKSHOP_ERP.build_queues;;
SELECT COUNT(*) AS regional_mail_hubs FROM NP_POST_OFFICES.regional_mail_hubs;;
SELECT COUNT(*) AS wish_list_intake FROM NP_POST_OFFICES.wish_list_intake
