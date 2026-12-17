# frozen_string_literal: true

Rails.application.routes.draw do
  mount_i18n_proofreading at: '/i18n_proofreading'
  get 'sample', to: 'sample#show'
  get 'sample/turbo.js', to: 'sample#turbo'
  post 'sample', to: 'sample#show'
  get 'sample/data', to: 'sample#data'
end
