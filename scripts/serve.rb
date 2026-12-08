#!/usr/bin/env ruby
# Uses WEBrick, included in macOS's system Ruby. No package install needed there.
require 'webrick'

root = File.expand_path('..', __dir__)
port = Integer(ENV.fetch('PORT', '8000'))

class PublicFiles < WEBrick::HTTPServlet::FileHandler
  def service(request, response)
    response['Cache-Control'] = 'no-store'
    if request.path.split('/').any? { |part| part.start_with?('.') }
      raise WEBrick::HTTPStatus::NotFound
    end
    super
  end
end

server = WEBrick::HTTPServer.new(
  :Port => port, :BindAddress => '127.0.0.1',
  :MimeTypes => WEBrick::HTTPUtils::DefaultMimeTypes.merge('wasm' => 'application/wasm'),
  :AccessLog => [], :Logger => WEBrick::Log.new($stderr, WEBrick::Log::WARN)
)
server.mount('/', PublicFiles, root, :FancyIndexing => false)
trap('INT') { server.shutdown }
trap('TERM') { server.shutdown }
puts "Chess training board: http://localhost:#{port}"
$stdout.flush
server.start
