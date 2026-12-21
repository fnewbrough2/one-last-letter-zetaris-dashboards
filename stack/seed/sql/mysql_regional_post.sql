-- Regional Post Offices schema (MySQL 8.4). SYNTHETIC data.
CREATE TABLE IF NOT EXISTS regional_mail_hubs (
  hub_id                  varchar(12)  PRIMARY KEY,
  hub_name                varchar(120) NOT NULL,
  country_code            char(2)      NOT NULL,
  country_name            varchar(80)  NOT NULL,
  region_code             varchar(8)   NOT NULL,
  sector_group            varchar(24)  NOT NULL,
  latitude                double       NOT NULL,
  longitude               double       NOT NULL,
  letters_received_today  int          NOT NULL,
  backlog_letters         int          NOT NULL,
  sorting_capacity_per_hr int          NOT NULL,
  hub_status              varchar(12)  NOT NULL,
  INDEX idx_hubs_region (region_code),
  INDEX idx_hubs_sg (sector_group)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS wish_list_intake (
  wish_id      varchar(16) PRIMARY KEY,
  household_id varchar(14) NOT NULL,
  hub_id       varchar(12) NOT NULL,
  sku_id       varchar(16) NOT NULL,
  received_ts  datetime    NOT NULL,
  channel      varchar(12) NOT NULL,
  quantity     tinyint     NOT NULL,
  wish_status  varchar(12) NOT NULL,
  INDEX idx_wish_hub (hub_id),
  INDEX idx_wish_hh (household_id),
  INDEX idx_wish_sku (sku_id)
) ENGINE=InnoDB;
