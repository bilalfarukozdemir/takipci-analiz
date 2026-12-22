Pod::Spec.new do |s|
  s.name           = 'IgCookies'
  s.version        = '1.0.0'
  s.summary        = 'Kalıcı WKWebView deposundan Instagram oturumunu siler'
  s.description    = 'Kalıcı WKWebView deposundan yalnız instagram.com ve facebook.com kayıtlarını siler'
  s.license        = 'MIT'
  s.author         = 'takipci-analiz'
  s.homepage       = 'https://github.com/bilalfarukozdemir/takipci-analiz'
  s.platforms      = {
    :ios => '16.4'
  }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/bilalfarukozdemir/takipci-analiz.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
