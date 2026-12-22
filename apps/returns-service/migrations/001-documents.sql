create table documents (merchant text not null, id text not null, body jsonb not null, primary key (merchant,id));
