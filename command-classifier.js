







const COMMAND_CATEGORIES = [
  
  
  
  {
    id: 1, nameAr: 'أوامر سطر الأوامر', nameEn: 'Command-Line Commands',
    group: 'core', shell: 'auto',
    patterns: [/.*/] 
  },
  {
    id: 2, nameAr: 'أوامر شل', nameEn: 'Shell Commands',
    group: 'core', shell: 'auto',
    patterns: [/^dir\b/, /^ls\b/, /^echo\b/, /^type\b/, /^cat\b/, /^clear\b/, /^cls\b/, /^env\b/, /^set\b/, /^export\b/, /^source\b/]
  },
  {
    id: 3, nameAr: 'أوامر شل المدمجة', nameEn: 'Shell Built-in Commands',
    group: 'core', shell: 'auto',
    patterns: [/^cd\b/, /^pushd\b/, /^popd\b/, /^set\b/, /^unset\b/, /^alias\b/, /^unalias\b/, /^type\b/, /^which\b/, /^where\b/, /^help\b/, /^history\b/, /^exit\b/, /^logout\b/, /^exec\b/, /^trap\b/, /^umask\b/, /^wait\b/, /^read\b/, /^shift\b/, /^return\b/, /^declare\b/, /^local\b/, /^readonly\b/, /^typeset\b/]
  },
  {
    id: 4, nameAr: 'أوامر PHP من سطر واحد', nameEn: 'PHP One-liner Commands',
    group: 'php', shell: 'cmd',
    patterns: [/^php\s+-r\s+/, /^php\s+-R\s+/, /^php\s+-e\s+/]
  },
  {
    id: 5, nameAr: 'أوامر PHP بواجهة CLI', nameEn: 'PHP CLI Commands',
    group: 'php', shell: 'cmd',
    patterns: [/^php\s+/, /^php\d+\s+/],
    isServerCmd: true, serverPattern: /php\s+-S\s+(?:localhost:)?(\d+)/, portGroup: 1, serverName: 'php-server'
  },
  {
    id: 6, nameAr: 'أوامر نظام الملفات', nameEn: 'Filesystem Commands',
    group: 'filesystem', shell: 'auto',
    patterns: [/^df\b/, /^du\b/, /^mount\b/, /^umount\b/, /^fdisk\b/, /^mkfs\b/, /^fsck\b/, /^lsblk\b/, /^blkid\b/, /^findmnt\b/, /^stat\b/, /^file\b/, /^readlink\b/, /^realpath\b/, /^basename\b/, /^dirname\b/]
  },
  {
    id: 7, nameAr: 'أوامر إدارة الملفات والمجلدات', nameEn: 'File & Directory Management Commands',
    group: 'filesystem', shell: 'auto',
    patterns: [/^mkdir\b/, /^rmdir\b/, /^md\b/, /^rd\b/, /^del\b/, /^rm\b/, /^copy\b/, /^cp\b/, /^move\b/, /^mv\b/, /^ren\b/, /^rename\b/, /^touch\b/, /^chmod\b/, /^chown\b/, /^chgrp\b/, /^ln\b/, /^mklink\b/, /^attrib\b/, /^xcopy\b/, /^robocopy\b/, /^tree\b/]
  },

  
  
  
  {
    id: 8, nameAr: 'دوال PHP', nameEn: 'PHP Functions',
    group: 'php_lang', shell: 'cmd',
    patterns: [/^function\s+\w+\s*\(/, /^php\s+-r\s+.*function\s+/],
    phpConstruct: 'functions'
  },
  {
    id: 9, nameAr: 'جمل PHP', nameEn: 'PHP Statements',
    group: 'php_lang', shell: 'cmd',
    patterns: [/^php\s+-r\s+.*(echo|print|return|include|require|throw|yield|match)\b/],
    phpConstruct: 'statements'
  },
  {
    id: 10, nameAr: 'تراكيب التحكم في PHP', nameEn: 'PHP Control Structures',
    group: 'php_lang', shell: 'cmd',
    patterns: [/^php\s+-r\s+.*(if|else|elseif|while|for|foreach|switch|case|try|catch|finally)\b/],
    phpConstruct: 'controlStructures'
  },
  {
    id: 11, nameAr: 'استدعاء دوال الكائنات', nameEn: 'Object Method Calls',
    group: 'php_lang', shell: 'cmd',
    patterns: [/^php\s+-r\s+.*->/, /^php\s+-r\s+.*::/],
    phpConstruct: 'objectCalls'
  },
  {
    id: 12, nameAr: 'المتغيرات في PHP', nameEn: 'PHP Variables',
    group: 'php_lang', shell: 'cmd',
    patterns: [/^php\s+-r\s+.*\$\w+/],
    phpConstruct: 'variables'
  },
  {
    id: 13, nameAr: 'الثوابت في PHP', nameEn: 'PHP Constants',
    group: 'php_lang', shell: 'cmd',
    patterns: [/^php\s+-r\s+.*define\s*\(/, /^php\s+-r\s+.*const\s+/],
    phpConstruct: 'constants'
  },

  
  
  
  {
    id: 14, nameAr: 'عوامل إعادة التوجيه', nameEn: 'Redirection Operators',
    group: 'operators', shell: 'auto',
    patterns: [/\s>\s/, /\s>>\s/, /\s<\s/, /\s2>\s/, /\s2>>\s/, /\s&>\s/, /\s&>>\s/]
  },
  {
    id: 15, nameAr: 'عوامل فصل الأوامر', nameEn: 'Command Separators',
    group: 'operators', shell: 'auto',
    patterns: [/\s;\s/, /;\s*$/]
  },
  {
    id: 16, nameAr: 'عوامل الفصل الشرطية', nameEn: 'Conditional Command Separators',
    group: 'operators', shell: 'auto',
    patterns: [/\s&&\s/, /\s\|\|\s/]
  },
  {
    id: 17, nameAr: 'عوامل الخطأ (stderr)', nameEn: 'Error Redirection Operators',
    group: 'operators', shell: 'auto',
    patterns: [/\s2>\s/, /\s2>>\s/, /\s2>&1/, /\s2>\s*nul/, /\s2>\s*\/dev\/null/]
  },
  {
    id: 18, nameAr: 'جهاز nul', nameEn: 'Null Device',
    group: 'operators', shell: 'auto',
    patterns: [/>nul/, />\/dev\/null/, /2>nul/, /2>\/dev\/null/, />\s*nul/, />\s*\/dev\/null/]
  },
  {
    id: 19, nameAr: 'خطوط الأنابيب', nameEn: 'Pipes (|)',
    group: 'operators', shell: 'auto',
    patterns: [/\|/]
  },

  
  
  
  {
    id: 20, nameAr: 'أوامر باچ (ويندوز)', nameEn: 'Batch Commands',
    group: 'shell', shell: 'cmd',
    patterns: [/^@echo\b/, /^@?echo\s+off/, /^setlocal\b/, /^endlocal\b/, /^call\b/, /^start\b/, /^pause\b/, /^timeout\b/, /^choice\b/, /^color\b/, /^title\b/, /^cls\b/, /^vol\b/, /^label\b/, /^verify\b/, /^assoc\b/, /^ftype\b/, /^for\s+\/[a-z]/, /^if\s+(?:not\s+)?(?:exist|defined|errorlevel)/, /^goto\b/, /^shift\b/]
  },
  {
    id: 21, nameAr: 'أوامر باش (لينكس/ماك)', nameEn: 'Bash Commands',
    group: 'shell', shell: 'bash',
    patterns: [/^#!/, /^sudo\b/, /^apt[\s-]/, /^apt-get\b/, /^yum\b/, /^dnf\b/, /^pacman\b/, /^zypper\b/, /^brew\b/, /^snap\b/, /^flatpak\b/, /^systemctl\b/, /^service\b/, /^crontab\b/, /^at\b/, /^nohup\b/, /^screen\b/, /^tmux\b/, /^ssh\b/, /^scp\b/, /^rsync\b/, /^tar\b/, /^gzip\b/, /^gunzip\b/, /^zip\b/, /^unzip\b/, /^wget\b/, /^curl\s.*-o\b/, /^chmod\b/, /^chown\b/, /^chgrp\b/, /^useradd\b/, /^usermod\b/, /^userdel\b/, /^groupadd\b/, /^passwd\b/, /^visudo\b/, /^iptables\b/, /^ufw\b/, /^ls\b/, /^cat\b/, /^grep\b/, /^awk\b/, /^sed\b/, /^sort\b/, /^uniq\b/, /^wc\b/, /^head\b/, /^tail\b/, /^diff\b/, /^patch\b/, /^xargs\b/, /^find\b/, /^locate\b/, /^updatedb\b/, /^ps\b/, /^top\b/, /^htop\b/, /^kill\b/, /^killall\b/, /^nice\b/, /^renice\b/, /^bg\b/, /^fg\b/, /^jobs\b/, /^disown\b/, /^free\b/, /^vmstat\b/, /^iostat\b/, /^lsof\b/, /^strace\b/, /^dmesg\b/, /^lsblk\b/, /^blkid\b/, /^fdisk\b/, /^mkfs\b/, /^mount\b/, /^umount\b/, /^dd\b/, /^sync\b/, /^uname\b/, /^hostname\b/, /^ip\b/, /^ifconfig\b/, /^ping\b/, /^traceroute\b/, /^dig\b/, /^nslookup\b/, /^netstat\b/, /^ss\b/, /^nc\b/, /^ncat\b/, /^nmap\b/, /^openssl\b/, /^gpg\b/, /^make\b/, /^cmake\b/, /^gcc\b/, /^g\+\+\b/, /^clang\b/, /^ar\b/, /^ld\b/, /^objdump\b/, /^nm\b/, /^gdb\b/]
  },
  {
    id: 22, nameAr: 'أوامر PowerShell', nameEn: 'PowerShell Commands',
    group: 'shell', shell: 'powershell',
    patterns: [/^Get-/, /^Set-/, /^New-/, /^Remove-/, /^Invoke-/, /^Import-/, /^Export-/, /^Add-/, /^Clear-/, /^Copy-/, /^Move-/, /^Rename-/, /^Start-/, /^Stop-/, /^Restart-/, /^Suspend-/, /^Resume-/, /^Wait-/, /^Write-/, /^Read-/, /^Out-/, /^Format-/, /^Sort-/, /^Group-/, /^Where-/, /^ForEach-/, /^Select-/, /^Measure-/, /^Compare-/, /^Test-/, /^Push-/, /^Pop-/, /^Enable-/, /^Disable-/, /^Install-/, /^Uninstall-/, /^Register-/, /^Unregister-/, /^Save-/, /^Update-/, /^Merge-/, /^Split-/, /^ConvertTo-/, /^ConvertFrom-/, /^Enter-/, /^Exit-/, /^Connect-/, /^Disconnect-/, /^Receive-/, /^Send-/, /^Mount-/, /^Dismount-/, /^Debug-/, /^Trace-/, /^Assert-/, /^Protect-/, /^Unprotect-/, /^Limit-/, /^Reset-/, /^Redo-/, /^Undo-/, /^Lock-/, /^Unlock-/, /^Show-/, /^Hide-/, /^Publish-/, /^Unpublish-/, /^Backup-/, /^Restore-/, /^Sync-/, /^Use-/, /^Select-Object\b/, /^Get-Process\b/, /^Get-Service\b/, /^Get-ChildItem\b/, /^Get-Content\b/, /^Set-Content\b/, /^Get-Date\b/, /^Set-Date\b/, /^Get-Location\b/, /^Set-Location\b/, /^Get-Alias\b/, /^Set-Alias\b/, /^\$PSVersionTable/, /^\$Error/, /^\$_/, /^\$\w+\s*=/, /^powershell\b/, /^pwsh\b/, /^cmdlet\s/]
  },
  {
    id: 23, nameAr: 'أوامر طرفية', nameEn: 'Terminal Commands',
    group: 'core', shell: 'auto',
    patterns: [/.*/] 
  },
  {
    id: 24, nameAr: 'أوامر وحدة التحكم', nameEn: 'Console Commands',
    group: 'core', shell: 'auto',
    patterns: [/.*/] 
  },

  
  
  
  {
    id: 25, nameAr: 'أوامر Go', nameEn: 'Go Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^go\s+(run|build|test|mod|get|install|generate|vet|fmt|clean|doc|env|list|tool|version|bug)\b/, /^go\s+$/, /^gofmt\b/, /^goimports\b/]
  },
  {
    id: 26, nameAr: 'أوامر Java', nameEn: 'Java Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^javac?\s/, /^jar\s/, /^javadoc\b/, /^javap\b/, /^jdb\b/, /^jconsole\b/, /^jvisualvm\b/, /^jps\b/, /^jstack\b/, /^jmap\b/, /^jhat\b/, /^jstat\b/, /^jinfo\b/, /^jrunscript\b/, /^jshell\b/, /^jlink\b/, /^jmod\b/, /^jpackage\b/, /^jdeprscan\b/, /^jimage\b/]
  },
  {
    id: 27, nameAr: 'أوامر Kotlin', nameEn: 'Kotlin Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^kotlinc?\s/, /^kotlin\s/, /^kscript\b/]
  },
  {
    id: 28, nameAr: 'أوامر Rust', nameEn: 'Rust Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^rustc\s/, /^rustup\s/, /^cargo\s/],
    isServerCmd: false
  },
  {
    id: 29, nameAr: 'أوامر C/C++', nameEn: 'C/C++ Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^gcc\b/, /^g\+\+\b/, /^clang\b/, /^clang\+\+\b/, /^cl\.exe\b/, /^cmake\b/, /^make\b/, /^mingw32-make\b/, /^nmake\b/, /^msbuild\b/, /^devenv\b/, /^gdb\b/, /^lldb\b/, /^ar\b/, /^ld\b/, /^objdump\b/, /^nm\b/, /^strip\b/, /^ranlib\b/, /^size\b/, /^strings\b/]
  },
  {
    id: 30, nameAr: 'أوامر Ruby', nameEn: 'Ruby Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^ruby\s/, /^gem\s/, /^bundle\b/, /^bundler\b/, /^rake\b/, /^irb\b/, /^pry\b/, /^rubocop\b/, /^rspec\b/]
  },
  {
    id: 31, nameAr: 'أوامر Swift', nameEn: 'Swift Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^swiftc?\s/, /^swift\s/, /^xcodebuild\b/, /^xcode-select\b/, /^xcrun\b/, /^simctl\b/, /^instruments\b/, /^swiftlint\b/, /^cocoapods\b/, /^pod\s/]
  },
  {
    id: 32, nameAr: 'أوامر Dart/Flutter', nameEn: 'Dart/Flutter Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^dart\s/, /^flutter\s/],
    isServerCmd: true, serverPattern: /flutter\s+run/, serverName: 'flutter-server', defaultPort: 8080
  },
  {
    id: 33, nameAr: 'أوامر C#/.NET', nameEn: 'C#/.NET Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^dotnet\s/, /^csc\b/, /^mcs\b/, /^mono\s/, /^nuget\b/, /^msbuild\b/],
    isServerCmd: true, serverPattern: /dotnet\s+(run|watch)/, serverName: 'dotnet-server', defaultPort: 5000
  },
  {
    id: 34, nameAr: 'أوامر TypeScript', nameEn: 'TypeScript Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^tsc\s/, /^ts-node\b/, /^tsx\b/, /^tslint\b/, /^deno\s/],
    isServerCmd: true, serverPattern: /deno\s+(serve|run\s.*--watch)/, serverName: 'deno-server', defaultPort: 8000
  },
  {
    id: 35, nameAr: 'أوامر R', nameEn: 'R Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^Rscript\b/, /^R\s+CMD\b/, /^R\b.*--vanilla/, /^radian\b/]
  },
  {
    id: 36, nameAr: 'أوامر Scala', nameEn: 'Scala Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^scala\s/, /^scalac\s/, /^sbt\s/, /^mill\s/, /^ammonite\b/, /^cs\b/, /^coursier\b/]
  },
  {
    id: 37, nameAr: 'أوامر Perl', nameEn: 'Perl Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^perl\s/, /^perlbrew\b/, /^cpan\b/, /^cpanm\b/, /^plenv\b/]
  },
  {
    id: 38, nameAr: 'أوامر Lua', nameEn: 'Lua Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^lua\s/, /^luajit\s/, /^luarocks\b/, /^luac\s/]
  },
  {
    id: 39, nameAr: 'أوامر Haskell', nameEn: 'Haskell Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^ghc\s/, /^ghci\b/, /^runhaskell\b/, /^runghc\b/, /^cabal\s/, /^stack\s/]
  },
  {
    id: 40, nameAr: 'أوامر Julia', nameEn: 'Julia Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^julia\s/, /^juliaup\b/]
  },
  {
    id: 41, nameAr: 'أوامر Elixir', nameEn: 'Elixir Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^elixir\s/, /^elixirc\s/, /^iex\b/, /^mix\s/, /^hex\b/, /^rebar3?\b/]
  },
  {
    id: 42, nameAr: 'أوامر Zig', nameEn: 'Zig Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^zig\s/]
  },

  
  
  
  {
    id: 43, nameAr: 'أوامر React', nameEn: 'React Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^npx\s+create-react-app\b/, /^react-native\s/, /^npx\s+react-native\b/, /^craco\b/, /^react-scripts\b/],
    isServerCmd: true, serverPattern: /react-scripts\s+start|npm\s+start/, serverName: 'react-dev', defaultPort: 3000
  },
  {
    id: 44, nameAr: 'أوامر Next.js', nameEn: 'Next.js Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^npx\s+create-next-app\b/, /^next\s+(dev|build|start|export|lint|info|telemetry)\b/],
    isServerCmd: true, serverPattern: /next\s+dev/, serverName: 'next-dev', defaultPort: 3000
  },
  {
    id: 45, nameAr: 'أوامر Vue.js', nameEn: 'Vue.js Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^vue\s+(create|add|serve|build|inspect|init|config)\b/, /^npx\s+@vue\/cli\b/, /^npx\s+create-vue\b/, /^vite\s/],
    isServerCmd: true, serverPattern: /vite\b|vue-cli-service\s+serve/, serverName: 'vue-dev', defaultPort: 5173
  },
  {
    id: 46, nameAr: 'أوامر Angular', nameEn: 'Angular Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^ng\s+(new|serve|build|generate|test|e2e|add|update|deploy|lint|run|analytics|config|doc|help|make-this-awesome)\b/, /^npx\s+@angular\/cli\b/],
    isServerCmd: true, serverPattern: /ng\s+serve/, serverName: 'angular-dev', defaultPort: 4200
  },
  {
    id: 47, nameAr: 'أوامر Svelte', nameEn: 'Svelte Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^npm\s+create\s+svelte\b/, /^npx\s+svelte-check\b/, /^npx\s+svelte-kit\b/],
    isServerCmd: true, serverPattern: /vite\s+dev|svelte-kit\s+dev/, serverName: 'svelte-dev', defaultPort: 5173
  },
  {
    id: 48, nameAr: 'أوامر Django', nameEn: 'Django Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^django-admin\s/, /^python\s+manage\.py\s/, /^python3?\s+manage\.py\s/],
    isServerCmd: true, serverPattern: /manage\.py\s+runserver/, serverName: 'django-server', defaultPort: 8000
  },
  {
    id: 49, nameAr: 'أوامر Flask', nameEn: 'Flask Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^flask\s/, /^flask\s+(run|routes|shell|db|migrate|upgrade|downgrade|init|stamp)\b/],
    isServerCmd: true, serverPattern: /flask\s+run/, serverName: 'flask-server', defaultPort: 5000
  },
  {
    id: 50, nameAr: 'أوامر Laravel', nameEn: 'Laravel Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^php\s+artisan\s/, /^laravel\s/, /^composer\s+create-project\s+laravel\b/],
    isServerCmd: true, serverPattern: /artisan\s+serve/, serverName: 'laravel-server', defaultPort: 8000
  },
  {
    id: 51, nameAr: 'أوامر Spring Boot', nameEn: 'Spring Boot Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^mvn\s+spring-boot:run\b/, /^gradle\s+bootRun\b/, /^spring\s+/, /\.\/mvnw\b/, /\.\/gradlew\b/],
    isServerCmd: true, serverPattern: /spring-boot:run|bootRun/, serverName: 'spring-server', defaultPort: 8080
  },
  {
    id: 52, nameAr: 'أوامر Express.js', nameEn: 'Express.js Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^npx\s+express-generator\b/, /^express\s/],
    isServerCmd: true, serverPattern: /node\s+(app|server|index)\.js/, serverName: 'express-server', defaultPort: 3000
  },
  {
    id: 53, nameAr: 'أوامر Ruby on Rails', nameEn: 'Rails Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^rails\s/, /^rails\s+(new|server|console|generate|g|destroy|d|db|migrate|routes|dbconsole|runner|plugin|app|credentials|encrypted|initializers|about|notes)\b/],
    isServerCmd: true, serverPattern: /rails\s+(server|s)/, serverName: 'rails-server', defaultPort: 3000
  },
  {
    id: 54, nameAr: 'أوامر ASP.NET', nameEn: 'ASP.NET Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^dotnet\s+new\b/, /^dotnet\s+(run|watch)\b/],
    isServerCmd: true, serverPattern: /dotnet\s+(run|watch)/, serverName: 'aspnet-server', defaultPort: 5000
  },
  {
    id: 55, nameAr: 'أوامر FastAPI', nameEn: 'FastAPI Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^uvicorn\s/, /^gunicorn\s/, /^hypercorn\s/],
    isServerCmd: true, serverPattern: /uvicorn\s+/, serverName: 'fastapi-server', defaultPort: 8000
  },
  {
    id: 56, nameAr: 'أوامر Flutter', nameEn: 'Flutter Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^flutter\s+(create|run|build|test|analyze|pub|doctor|clean|config|devices|emulators|install|logs|attach|drive|format|gen-l10n|symbolize|downgrade|upgrade|channel|version|precache)\b/],
    isServerCmd: true, serverPattern: /flutter\s+run/, serverName: 'flutter-server', defaultPort: 8080
  },
  {
    id: 57, nameAr: 'أوامر React Native', nameEn: 'React Native Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^npx\s+react-native\s/, /^react-native\s/],
    isServerCmd: true, serverPattern: /react-native\s+start/, serverName: 'rn-server', defaultPort: 8081
  },

  
  
  
  {
    id: 58, nameAr: 'أوامر npm', nameEn: 'npm Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^npm\b/],
    isServerCmd: true, serverPattern: /npm\s+(run\s+)?start/, serverName: 'npm-server', defaultPort: 3000
  },
  {
    id: 59, nameAr: 'أوامر yarn', nameEn: 'Yarn Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^yarn\b/],
    isServerCmd: true, serverPattern: /yarn\s+(run\s+)?start/, serverName: 'yarn-server', defaultPort: 3000
  },
  {
    id: 60, nameAr: 'أوامر pnpm', nameEn: 'pnpm Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^pnpm\b/],
    isServerCmd: true, serverPattern: /pnpm\s+(run\s+)?start/, serverName: 'pnpm-server', defaultPort: 3000
  },
  {
    id: 61, nameAr: 'أوامر pip', nameEn: 'pip Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^pip3?\s/]
  },
  {
    id: 62, nameAr: 'أوامر Composer', nameEn: 'Composer Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^composer\s/]
  },
  {
    id: 63, nameAr: 'أوامر Maven', nameEn: 'Maven Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^mvn\s/, /^\.\/mvnw\s/, /^mvnw\.cmd\s/]
  },
  {
    id: 64, nameAr: 'أوامر Gradle', nameEn: 'Gradle Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^gradle\s/, /^\.\/gradlew\s/, /^gradlew\.cmd\s/]
  },
  {
    id: 65, nameAr: 'أوامر Cargo', nameEn: 'Cargo Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^cargo\s/]
  },
  {
    id: 66, nameAr: 'أوامر NuGet', nameEn: 'NuGet Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^nuget\s/, /^dotnet\s+add\s+package\b/]
  },
  {
    id: 67, nameAr: 'أوامر CocoaPods', nameEn: 'CocoaPods Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^pod\s+(install|update|deintegrate|spec|repo|init|lib|search|list|outdated|cache|try)\b/]
  },
  {
    id: 68, nameAr: 'أوامر CMake', nameEn: 'CMake Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^cmake\s/, /^cmake\s+--build\b/, /^cmake\s+--install\b/, /^cmake\s+--preset\b/]
  },

  
  
  
  {
    id: 69, nameAr: 'أوامر Git', nameEn: 'Git Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^git\s/, /^gh\s/, /^hub\s/, /^gitk\b/, /^git-gui\b/, /^tig\b/, /^lazygit\b/]
  },
  {
    id: 70, nameAr: 'أوامر Docker', nameEn: 'Docker Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^docker\s/, /^docker-compose\s/, /^docker\s+compose\b/, /^podman\s/, /^buildah\s/, /^skopeo\b/]
  },
  {
    id: 71, nameAr: 'أوامر Kubernetes', nameEn: 'Kubernetes Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^kubectl\s/, /^helm\s/, /^minikube\s/, /^kind\s/, /^k3s\s/, /^k9s\b/, /^istioctl\b/, /^argocd\b/]
  },
  {
    id: 72, nameAr: 'أوامر Terraform', nameEn: 'Terraform Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^terraform\s/, /^tofu\s/, /^terragrunt\s/]
  },
  {
    id: 73, nameAr: 'أوامر Ansible', nameEn: 'Ansible Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^ansible\b/, /^ansible-playbook\b/, /^ansible-galaxy\b/, /^ansible-vault\b/, /^ansible-doc\b/]
  },
  {
    id: 74, nameAr: 'أوامر AWS CLI', nameEn: 'AWS CLI Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^aws\s/, /^sam\s/, /^cdk\s/, /^eb\s/, /^ecs-cli\b/]
  },
  {
    id: 75, nameAr: 'أوامر Heroku', nameEn: 'Heroku Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^heroku\s/]
  },
  {
    id: 76, nameAr: 'أوامر Vercel', nameEn: 'Vercel Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^vercel\b/, /^now\b/]
  },
  {
    id: 77, nameAr: 'أوامر Netlify', nameEn: 'Netlify Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^netlify\s/, /^ntl\s/]
  },

  
  
  
  {
    id: 78, nameAr: 'أوامر MySQL', nameEn: 'MySQL Commands',
    group: 'databases', shell: 'cmd',
    patterns: [/^mysql\s/, /^mysqldump\b/, /^mysqladmin\b/, /^mysqlcheck\b/, /^mysqlshow\b/, /^mysqlimport\b/, /^mysql_config_editor\b/]
  },
  {
    id: 79, nameAr: 'أوامر PostgreSQL', nameEn: 'PostgreSQL Commands',
    group: 'databases', shell: 'cmd',
    patterns: [/^psql\b/, /^pg_dump\b/, /^pg_restore\b/, /^createdb\b/, /^dropdb\b/, /^pg_isready\b/, /^pg_basebackup\b/, /^pgbench\b/]
  },
  {
    id: 80, nameAr: 'أوامر SQLite', nameEn: 'SQLite Commands',
    group: 'databases', shell: 'cmd',
    patterns: [/^sqlite3\s/, /^sqlite\b/]
  },
  {
    id: 81, nameAr: 'أوامر MongoDB', nameEn: 'MongoDB Commands',
    group: 'databases', shell: 'cmd',
    patterns: [/^mongosh?\s/, /^mongod\b/, /^mongos\b/, /^mongorestore\b/, /^mongodump\b/, /^mongoexport\b/, /^mongoimport\b/, /^mongostat\b/, /^mongotop\b/]
  },
  {
    id: 82, nameAr: 'أوامر Redis', nameEn: 'Redis Commands',
    group: 'databases', shell: 'cmd',
    patterns: [/^redis-cli\b/, /^redis-server\b/, /^redis-benchmark\b/, /^redis-check-aof\b/, /^redis-check-rdb\b/, /^redis-sentinel\b/]
  },

  
  
  
  {
    id: 83, nameAr: 'أوامر Clojure', nameEn: 'Clojure Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^clj\s/, /^clojure\s/, /^lein\s/, /^boot\s/]
  },
  {
    id: 84, nameAr: 'أوامر F#', nameEn: 'F# Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^dotnet\s+fsi\b/, /^fsharpc\b/, /^dotnet\s+run\b.*\.fsproj/]
  },
  {
    id: 85, nameAr: 'أوامر OCaml', nameEn: 'OCaml Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^ocaml\b/, /^ocamlfind\b/, /^dune\s/, /^opam\s/, /^utop\b/]
  },
  {
    id: 86, nameAr: 'أوامر Erlang', nameEn: 'Erlang Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^erl\b/, /^erlc\b/, /^rebar3?\s/, /^werl\b/]
  },
  {
    id: 87, nameAr: 'أوامر D', nameEn: 'D Language Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^dmd\b/, /^ldc2?\b/, /^gdc\b/, /^dub\s/]
  },
  {
    id: 88, nameAr: 'أوامر Nim', nameEn: 'Nim Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^nim\s/, /^nimble\s/]
  },
  {
    id: 89, nameAr: 'أوامر Crystal', nameEn: 'Crystal Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^crystal\s/, /^shards\s/]
  },
  {
    id: 90, nameAr: 'أوامر V', nameEn: 'V Language Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^v\s+/, /^vlang\b/]
  },
  {
    id: 91, nameAr: 'أوامر Objective-C', nameEn: 'Objective-C Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^xcrun\s/, /^clang\s.*-ObjC/, /^clang\s.*-fobjc/]
  },
  {
    id: 92, nameAr: 'أوامر Groovy', nameEn: 'Groovy Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^groovy\s/, /^groovyc\s/, /^grails\s/]
  },
  {
    id: 93, nameAr: 'أوامر Racket', nameEn: 'Racket Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^racket\s/, /^raco\s/, /^plt-r6rs\b/]
  },
  {
    id: 94, nameAr: 'أوامر Scheme', nameEn: 'Scheme Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^guile\s/, /^chicken\b/, /^csi\b/, /^csc\b/, /^mit-scheme\b/, /^chez\b/, /^r6rs\b/]
  },
  {
    id: 95, nameAr: 'أوامر Common Lisp', nameEn: 'Common Lisp Commands',
    group: 'languages', shell: 'cmd',
    patterns: [/^sbcl\b/, /^clisp\b/, /^ros\b/, /^ecl\b/, /^ccl\b/, /^abcl\b/]
  },
  {
    id: 96, nameAr: 'أوامر AWK/Sed', nameEn: 'AWK/Sed Commands',
    group: 'languages', shell: 'bash',
    patterns: [/^awk\s/, /^gawk\s/, /^mawk\s/, /^sed\s/, /^gsed\s/]
  },
  {
    id: 97, nameAr: 'أوامر PowerShell كـ لغة', nameEn: 'PowerShell Script Commands',
    group: 'languages', shell: 'powershell',
    patterns: [/^pwsh\s+-File\b/, /^powershell\s+-File\b/, /^\.\\[\w-]+\.ps1\b/]
  },

  
  
  
  {
    id: 98, nameAr: 'أوامر Nuxt.js', nameEn: 'Nuxt.js Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^npx\s+nuxi\b/, /^nuxi\s/, /^nuxt\s+(dev|build|generate|prepare|preview|analyze|info|upgrade|typecheck)\b/],
    isServerCmd: true, serverPattern: /nuxi\s+dev|nuxt\s+dev/, serverName: 'nuxt-dev', defaultPort: 3000
  },
  {
    id: 99, nameAr: 'أوامر Remix', nameEn: 'Remix Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^npx\s+remix\b/, /^remix\s+(dev|build|generate|reveal|routes|watch)\b/],
    isServerCmd: true, serverPattern: /remix\s+dev/, serverName: 'remix-dev', defaultPort: 3000
  },
  {
    id: 100, nameAr: 'أوامر Astro', nameEn: 'Astro Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^npx\s+create-astro\b/, /^astro\s+(dev|build|preview|check|add|db)\b/],
    isServerCmd: true, serverPattern: /astro\s+dev/, serverName: 'astro-dev', defaultPort: 4321
  },
  {
    id: 101, nameAr: 'أوامر SvelteKit', nameEn: 'SvelteKit Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^svelte-kit\s+(dev|build|preview|sync)\b/],
    isServerCmd: true, serverPattern: /svelte-kit\s+dev/, serverName: 'sveltekit-dev', defaultPort: 5173
  },
  {
    id: 102, nameAr: 'أوامر Solid.js', nameEn: 'Solid.js Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^npx\s+create-solid\b/, /^solid-start\s/],
    isServerCmd: true, serverPattern: /solid-start\s+dev|vinxi\s+dev/, serverName: 'solid-dev', defaultPort: 3000
  },
  {
    id: 103, nameAr: 'أوامر Qwik', nameEn: 'Qwik Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^npm\s+create\s+qwik\b/, /^qwik\s/],
    isServerCmd: true, serverPattern: /vite.*--mode.*ssr|qwik/, serverName: 'qwik-dev', defaultPort: 5173
  },
  {
    id: 104, nameAr: 'أوامر NestJS', nameEn: 'NestJS Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^nest\s+(new|start|build|generate|g|add|info|update)\b/],
    isServerCmd: true, serverPattern: /nest\s+start/, serverName: 'nestjs-server', defaultPort: 3000
  },
  {
    id: 105, nameAr: 'أوامر AdonisJS', nameEn: 'AdonisJS Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^node\s+ace\s/, /^adonis\s+(new|serve)\b/],
    isServerCmd: true, serverPattern: /node\s+ace\s+serve|adonis\s+serve/, serverName: 'adonis-server', defaultPort: 3333
  },
  {
    id: 106, nameAr: 'أوامر Phoenix (Elixir)', nameEn: 'Phoenix Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^mix\s+phx\./, /^mix\s+phx\.new\b/, /^mix\s+phx\.server\b/],
    isServerCmd: true, serverPattern: /mix\s+phx\.server/, serverName: 'phoenix-server', defaultPort: 4000
  },
  {
    id: 107, nameAr: 'أوامر Sinatra (Ruby)', nameEn: 'Sinatra Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^ruby\s+.*\.rb\s.*sinatra/, /^rackup\b/]
  },
  {
    id: 108, nameAr: 'أوامر Gin (Go)', nameEn: 'Gin Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^go\s+run\s+.*gin/, /^air\b/]
  },
  {
    id: 109, nameAr: 'أوامر Echo (Go)', nameEn: 'Echo Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^go\s+run\s+.*echo/]
  },
  {
    id: 110, nameAr: 'أوامر Fiber (Go)', nameEn: 'Fiber Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^go\s+run\s+.*fiber/]
  },
  {
    id: 111, nameAr: 'أوامر Quarkus (Java)', nameEn: 'Quarkus Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^mvn\s+quarkus:dev\b/, /^gradle\s+quarkusDev\b/, /^quarkus\s/],
    isServerCmd: true, serverPattern: /quarkus:dev|quarkusDev/, serverName: 'quarkus-server', defaultPort: 8080
  },
  {
    id: 112, nameAr: 'أوامر Micronaut (Java)', nameEn: 'Micronaut Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^mn\s+(create-app|create-client|create-function)\b/, /^micronaut\s+(create-app|create-client)\b/],
    isServerCmd: true, serverPattern: /micronaut.*run/, serverName: 'micronaut-server', defaultPort: 8080
  },
  {
    id: 113, nameAr: 'أوامر Ionic/Capacitor', nameEn: 'Ionic/Capacitor Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^ionic\s+(serve|build|start|generate|g|cap|deploy|monitor)\b/, /^cap\s+(sync|copy|add|run|open|update)\b/],
    isServerCmd: true, serverPattern: /ionic\s+serve/, serverName: 'ionic-dev', defaultPort: 8100
  },
  {
    id: 114, nameAr: 'أوامر Cordova', nameEn: 'Cordova Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^cordova\s+(create|build|run|platform|plugin|prepare|serve|emulate)\b/],
    isServerCmd: true, serverPattern: /cordova\s+serve/, serverName: 'cordova-server', defaultPort: 8000
  },
  {
    id: 115, nameAr: 'أوامر Expo', nameEn: 'Expo Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^expo\s+(start|build|publish|export|prebuild|install|customize|doctor|upgrade)\b/, /^npx\s+expo\s/],
    isServerCmd: true, serverPattern: /expo\s+start/, serverName: 'expo-dev', defaultPort: 8081
  },
  {
    id: 116, nameAr: 'أوامر Tauri', nameEn: 'Tauri Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^cargo\s+tauri\s/, /^tauri\s+(init|dev|build|icon|info|add|remove|plugin)\b/],
    isServerCmd: true, serverPattern: /tauri\s+dev/, serverName: 'tauri-dev', defaultPort: 1420
  },
  {
    id: 117, nameAr: 'أوامر Gatsby', nameEn: 'Gatsby Commands',
    group: 'frameworks', shell: 'cmd',
    patterns: [/^gatsby\s+(develop|build|serve|clean|info|new|plugin)\b/, /^npx\s+gatsby\s/],
    isServerCmd: true, serverPattern: /gatsby\s+develop/, serverName: 'gatsby-dev', defaultPort: 8000
  },

  
  
  
  {
    id: 118, nameAr: 'أوامر Bun', nameEn: 'Bun Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^bun\s+(run|install|add|remove|test|build|create|init|upgrade|pm|x|repl)\b/],
    isServerCmd: true, serverPattern: /bun\s+(run\s+)?--watch/, serverName: 'bun-server', defaultPort: 3000
  },
  {
    id: 119, nameAr: 'أوامر Deno', nameEn: 'Deno Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^deno\s+(run|compile|fmt|lint|cache|info|doc|test|bench|check|install|uninstall|upgrade|vendor|task|serve|init)\b/],
    isServerCmd: true, serverPattern: /deno\s+(serve|run.*--watch)/, serverName: 'deno-server', defaultPort: 8000
  },
  {
    id: 120, nameAr: 'أوامر Conda', nameEn: 'Conda Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^conda\s+(create|activate|deactivate|install|remove|update|list|env|search|clean|config|info|run|build|pack)\b/]
  },
  {
    id: 121, nameAr: 'أوامر Poetry', nameEn: 'Poetry Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^poetry\s+(new|install|add|remove|update|run|build|publish|config|show|search|lock|init|export|check|version|env|shell|self)\b/]
  },
  {
    id: 122, nameAr: 'أوامر Pipenv', nameEn: 'Pipenv Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^pipenv\s+(install|run|shell|lock|graph|open|check|clean|venv|requirements)\b/]
  },
  {
    id: 123, nameAr: 'أوامر Cabal (Haskell)', nameEn: 'Cabal Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^cabal\s+(build|run|test|install|update|init|clean|check|sdist|upload|configure)\b/]
  },
  {
    id: 124, nameAr: 'أوامر Mix (Elixir)', nameEn: 'Mix Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^mix\s+(new|compile|test|deps\.get|deps\.clean|deps\.update|deps\.unlock|deps\.tree|format|credo|dialyzer|ex_doc|release|ecto\.create|ecto\.migrate|ecto\.rollback)\b/]
  },
  {
    id: 125, nameAr: 'أوامر Pub (Dart)', nameEn: 'Dart Pub Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^dart\s+pub\s+(get|upgrade|add|remove|run|publish|cache|deps|downgrade|global|login|logout|outdated|spec|token)\b/]
  },
  {
    id: 126, nameAr: 'أوامر Swift Package Manager', nameEn: 'Swift Package Manager Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^swift\s+package\s+(init|build|test|run|clean|reset|update|resolve|dump-package|edit|unedit|generate-xcodeproj|show-dependencies)\b/]
  },
  {
    id: 127, nameAr: 'أوامر dotnet tool', nameEn: '.NET Tool Commands',
    group: 'packages', shell: 'cmd',
    patterns: [/^dotnet\s+tool\s+(install|uninstall|update|list|run|restore|create)\b/]
  },

  
  
  
  {
    id: 128, nameAr: 'أوامر Jenkins', nameEn: 'Jenkins Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^jenkins-cli\b/, /^java\s+-jar\s+jenkins\.war/, /^jenkins\b/]
  },
  {
    id: 129, nameAr: 'أوامر GitHub CLI', nameEn: 'GitHub CLI Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^gh\s+(repo|pr|issue|workflow|run|release|gist|auth|api|browse|codespace|config|extensions|secret|ssh|status|label|project|actions|cache|variable|environment|ruleset|search|api)\b/]
  },
  {
    id: 130, nameAr: 'أوامر CircleCI', nameEn: 'CircleCI Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^circleci\s/, /^circleci\s+(config|setup|build|test|validate|version|help|local)\b/]
  },
  {
    id: 131, nameAr: 'أوامر ArgoCD', nameEn: 'ArgoCD Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^argocd\s+(app|proj|repo|cluster|context|account|cert|gpg|login|logout|relogin|cluster|repo)\b/]
  },
  {
    id: 132, nameAr: 'أوامر Rancher', nameEn: 'Rancher Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^rancher\b/, /^rancherctl\b/]
  },
  {
    id: 133, nameAr: 'أوامر Grafana', nameEn: 'Grafana Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^grafana-cli\b/, /^grafana-server\b/]
  },
  {
    id: 134, nameAr: 'أوامر Prometheus', nameEn: 'Prometheus Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^prometheus\b/, /^promtool\b/, /^promtool\s+(check|query|test|tsdb)\b/]
  },
  {
    id: 135, nameAr: 'أوامر Vault (HashiCorp)', nameEn: 'Vault Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^vault\s+(server|kv|auth|secrets|token|policy|audit|operator|status|login|logout|unwrap|patch|read|write|delete|list|health|version)\b/]
  },
  {
    id: 136, nameAr: 'أوامر Consul', nameEn: 'Consul Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^consul\s+(agent|kv|service|catalog|members|info|join|leave|reload|lock|watch|connect|intention|acl|operator|snapshot|debug|validate|version)\b/]
  },
  {
    id: 137, nameAr: 'أوامر etcd', nameEn: 'etcd Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^etcd\b/, /^etcdctl\s+(get|put|del|watch|lease|endpoint|member|alarm|auth|check|compact|defrag|endpoint|move-leader|snapshot|status|version)\b/]
  },
  {
    id: 138, nameAr: 'أوامر Nginx', nameEn: 'Nginx Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^nginx\s/, /^nginx\s+(-t|-T|-s|-v|-V|-h)\b/]
  },
  {
    id: 139, nameAr: 'أوامر Apache', nameEn: 'Apache Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^apachectl\b/, /^httpd\s/, /^apache2\s/]
  },
  {
    id: 140, nameAr: 'أوامر Caddy', nameEn: 'Caddy Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^caddy\s+(start|stop|reload|run|validate|environ|version|list-modules|man-id|trust|untrust|hash-password|add-package|remove-package)\b/]
  },
  {
    id: 141, nameAr: 'أوامر Cloudflare Wrangler', nameEn: 'Cloudflare Wrangler Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^wrangler\s+(dev|deploy|publish|init|generate|login|logout|whoami|secret|kv|r2|d1|pages|queues|vectorize|hyperdrive)\b/, /^npx\s+wrangler\s/]
  },
  {
    id: 142, nameAr: 'أوامر Firebase', nameEn: 'Firebase Commands',
    group: 'devops', shell: 'cmd',
    patterns: [/^firebase\s+(deploy|serve|init|login|logout|use|projects|list|open|setup|functions|firestore|database|hosting|storage|emulators|ext|appdistribution|crashlytics|remoteconfig|ml|dataconnect)\b/]
  },

  
  
  
  {
    id: 143, nameAr: 'أوامر Cassandra', nameEn: 'Cassandra Commands',
    group: 'databases', shell: 'cmd',
    patterns: [/^cqlsh\b/, /^nodetool\s/, /^cassandra\b/, /^cassandra-loader\b/, /^sstabledump\b/]
  },
  {
    id: 144, nameAr: 'أوامر CouchDB', nameEn: 'CouchDB Commands',
    group: 'databases', shell: 'cmd',
    patterns: [/^couchdb\b/, /^couch\b/]
  },
  {
    id: 145, nameAr: 'أوامر Neo4j', nameEn: 'Neo4j Commands',
    group: 'databases', shell: 'cmd',
    patterns: [/^neo4j\b/, /^cypher-shell\b/, /^neo4j-admin\b/]
  },
  {
    id: 146, nameAr: 'أوامر InfluxDB', nameEn: 'InfluxDB Commands',
    group: 'databases', shell: 'cmd',
    patterns: [/^influx\b/, /^influxd\b/, /^influx\s+(query|write|bucket|org|auth|config|setup|delete|inspect|server-config|telegrafs|templates|v1|task|secret)\b/]
  },
  {
    id: 147, nameAr: 'أوامر Elasticsearch', nameEn: 'Elasticsearch Commands',
    group: 'databases', shell: 'cmd',
    patterns: [/^elasticsearch\b/, /^elastic\b/, /^elastic-search\b/, /^elasticsearch-reset-password\b/, /^elasticsearch-setup-passwords\b/, /^elasticsearch-keystore\b/, /^elasticsearch-plugin\b/, /^kibana\b/]
  },
  {
    id: 148, nameAr: 'أوامر ClickHouse', nameEn: 'ClickHouse Commands',
    group: 'databases', shell: 'cmd',
    patterns: [/^clickhouse-client\b/, /^clickhouse-server\b/, /^clickhouse-benchmark\b/, /^clickhouse-copier\b/, /^clickhouse-local\b/, /^clickhouse-extract-from-config\b/, /^clickhouse-compressor\b/, /^clickhouse\s/]
  },
  {
    id: 149, nameAr: 'أوامر CockroachDB', nameEn: 'CockroachDB Commands',
    group: 'databases', shell: 'cmd',
    patterns: [/^cockroach\s+(start|init|sql|node|quit|dump|debug|cert|user|zone|job|nodelocal|import|debug|gen|start-single-node|demo|convert-url|connect)\b/]
  },
  {
    id: 150, nameAr: 'أوامر DynamoDB Local', nameEn: 'DynamoDB Local Commands',
    group: 'databases', shell: 'cmd',
    patterns: [/^java\s+-jar\s+DynamoDBLocal/, /^aws\s+dynamodb\s/]
  },

  
  
  
  {
    id: 151, nameAr: 'أوامر Kafka', nameEn: 'Kafka Commands',
    group: 'messaging', shell: 'cmd',
    patterns: [/^kafka-server-start\b/, /^kafka-server-stop\b/, /^kafka-topics\b/, /^kafka-console-producer\b/, /^kafka-console-consumer\b/, /^kafka-consumer-groups\b/, /^kafka-configs\b/, /^kafka-broker-api-versions\b/, /^kafka-streams-application-reset\b/, /^connect-distributed\b/, /^connect-standalone\b/]
  },
  {
    id: 152, nameAr: 'أوامر RabbitMQ', nameEn: 'RabbitMQ Commands',
    group: 'messaging', shell: 'cmd',
    patterns: [/^rabbitmqctl\b/, /^rabbitmq-server\b/, /^rabbitmq-plugins\b/, /^rabbitmq-diagnostics\b/, /^rabbitmq-queues\b/, /^rabbitmq-upgrade\b/]
  },
  {
    id: 153, nameAr: 'أوامر NATS', nameEn: 'NATS Commands',
    group: 'messaging', shell: 'cmd',
    patterns: [/^nats-server\b/, /^nats\s+(pub|sub|req|reply|stream|consumer|kv|context|account|server|bench|backup|restore|events|info)\b/]
  },
  {
    id: 154, nameAr: 'أوامر Redis Pub/Sub', nameEn: 'Redis Pub/Sub Commands',
    group: 'messaging', shell: 'cmd',
    patterns: [/^redis-cli\s+(publish|subscribe|psubscribe|punsubscribe)\b/]
  },
  {
    id: 155, nameAr: 'أوامر ZeroMQ', nameEn: 'ZeroMQ Commands',
    group: 'messaging', shell: 'cmd',
    patterns: [/^zmq\b/, /^czmq\b/]
  },

  
  
  
  {
    id: 156, nameAr: 'أوامر Jest', nameEn: 'Jest Commands',
    group: 'testing', shell: 'cmd',
    patterns: [/^npx\s+jest\b/, /^jest\s/, /^npm\s+test\b/]
  },
  {
    id: 157, nameAr: 'أوامر Mocha', nameEn: 'Mocha Commands',
    group: 'testing', shell: 'cmd',
    patterns: [/^npx\s+mocha\b/, /^mocha\s/]
  },
  {
    id: 158, nameAr: 'أوامر Cypress', nameEn: 'Cypress Commands',
    group: 'testing', shell: 'cmd',
    patterns: [/^npx\s+cypress\s+(open|run|verify|cache|info)\b/, /^cypress\s+(open|run)\b/]
  },
  {
    id: 159, nameAr: 'أوامر Playwright', nameEn: 'Playwright Commands',
    group: 'testing', shell: 'cmd',
    patterns: [/^npx\s+playwright\s+(test|show-report|codegen|install|cr)\b/, /^playwright\s+(test|show-report|codegen)\b/]
  },
  {
    id: 160, nameAr: 'أوامر Selenium', nameEn: 'Selenium Commands',
    group: 'testing', shell: 'cmd',
    patterns: [/^selenium-standalone\b/, /^webdriver-manager\b/, /^chromedriver\b/, /^geckodriver\b/, /^selenium-webdriver\b/]
  },
  {
    id: 161, nameAr: 'أوامر PHPUnit', nameEn: 'PHPUnit Commands',
    group: 'testing', shell: 'cmd',
    patterns: [/^\.\/vendor\/bin\/phpunit\b/, /^phpunit\s/, /^php\s+vendor\/phpunit\/phpunit\/phpunit/]
  },
  {
    id: 162, nameAr: 'أوامر Pytest', nameEn: 'Pytest Commands',
    group: 'testing', shell: 'cmd',
    patterns: [/^pytest\s/, /^python\s+-m\s+pytest\b/, /^python3\s+-m\s+pytest\b/]
  },
  {
    id: 163, nameAr: 'أوامر JUnit', nameEn: 'JUnit Commands',
    group: 'testing', shell: 'cmd',
    patterns: [/^mvn\s+test\b/, /^gradle\s+test\b/, /^\.\/mvnw\s+test\b/, /^\.\/gradlew\s+test\b/]
  },
  {
    id: 164, nameAr: 'أوامر RSpec', nameEn: 'RSpec Commands',
    group: 'testing', shell: 'cmd',
    patterns: [/^rspec\s/, /^bundle\s+exec\s+rspec\b/]
  },
  {
    id: 165, nameAr: 'أوامر Vitest', nameEn: 'Vitest Commands',
    group: 'testing', shell: 'cmd',
    patterns: [/^npx\s+vitest\s/, /^vitest\s/]
  },

  
  
  
  {
    id: 166, nameAr: 'أوامر ESLint', nameEn: 'ESLint Commands',
    group: 'linting', shell: 'cmd',
    patterns: [/^npx\s+eslint\b/, /^eslint\s/]
  },
  {
    id: 167, nameAr: 'أوامر Prettier', nameEn: 'Prettier Commands',
    group: 'linting', shell: 'cmd',
    patterns: [/^npx\s+prettier\b/, /^prettier\s/]
  },
  {
    id: 168, nameAr: 'أوامر Pylint/Flake8', nameEn: 'Pylint/Flake8 Commands',
    group: 'linting', shell: 'cmd',
    patterns: [/^pylint\s/, /^flake8\s/, /^pycodestyle\b/, /^pyflakes\b/]
  },
  {
    id: 169, nameAr: 'أوامر Black (Python)', nameEn: 'Black Commands',
    group: 'linting', shell: 'cmd',
    patterns: [/^black\s/, /^python\s+-m\s+black\b/, /^python3\s+-m\s+black\b/]
  },
  {
    id: 170, nameAr: 'أوامر Rubocop', nameEn: 'RuboCop Commands',
    group: 'linting', shell: 'cmd',
    patterns: [/^rubocop\s/, /^bundle\s+exec\s+rubocop\b/]
  },
  {
    id: 171, nameAr: 'أوامر Clippy (Rust)', nameEn: 'Clippy Commands',
    group: 'linting', shell: 'cmd',
    patterns: [/^cargo\s+clippy\b/, /^rustup\s+run\s+.*clippy/]
  },
  {
    id: 172, nameAr: 'أوامر Stylelint', nameEn: 'Stylelint Commands',
    group: 'linting', shell: 'cmd',
    patterns: [/^npx\s+stylelint\b/, /^stylelint\s/]
  },
  {
    id: 173, nameAr: 'أوامر Biome', nameEn: 'Biome Commands',
    group: 'linting', shell: 'cmd',
    patterns: [/^npx\s+biome\s+(check|format|lint|ci|migrate|init|start)\b/, /^biome\s+(check|format|lint|ci)\b/]
  },
];






function detectShell(command) {
  const cmd = command.trim();

  
  const psPatterns = [
    /^Get-/, /^Set-/, /^New-/, /^Remove-/, /^Invoke-/,
    /^Import-/, /^Export-/, /^Add-/, /^Clear-/, /^Copy-/,
    /^Move-/, /^Rename-/, /^Start-/, /^Stop-/, /^Restart-/,
    /^Write-/, /^Read-/, /^Out-/, /^Format-/, /^Sort-/,
    /^Where-/, /^ForEach-/, /^Select-/, /^Measure-/, /^Compare-/,
    /^Test-/, /^Enable-/, /^Disable-/, /^Install-/, /^Uninstall-/,
    /^Register-/, /^Save-/, /^Update-/, /^ConvertTo-/, /^ConvertFrom-/,
    /^Connect-/, /^Disconnect-/, /^Debug-/, /^Protect-/, /^Unprotect-/,
    /^Show-/, /^Publish-/, /^Backup-/, /^Restore-/, /^Sync-/,
    /^\$PSVersionTable/, /^\$Error/, /^\$_/, /^\$\w+\s*=/,
    /^powershell\b/, /^pwsh\b/
  ];
  if (psPatterns.some(p => p.test(cmd))) return 'powershell';

  
  const bashPatterns = [
    /^#!/, /^sudo\b/, /^apt[\s-]/, /^apt-get\b/, /^yum\b/,
    /^dnf\b/, /^pacman\b/, /^brew\b/, /^systemctl\b/, /^service\b/,
    /^crontab\b/, /^nohup\b/, /^screen\b/, /^tmux\b/,
    /^ssh\b/, /^scp\b/, /^rsync\b/, /^tar\s/, /^gzip\b/,
    /^wget\b/, /^chmod\b/, /^chown\b/, /^useradd\b/,
    /^ps\s/, /^top\b/, /^htop\b/, /^kill\s/, /^killall\b/,
    /^free\b/, /^lsof\b/, /^strace\b/, /^dmesg\b/,
    /^ip\s/, /^ifconfig\b/, /^ping\b/, /^traceroute\b/,
    /^dig\b/, /^nslookup\b/, /^netstat\b/, /^ss\b/,
    /^nc\b/, /^nmap\b/, /^openssl\b/, /^gpg\b/,
    /^ls\s/, /^cat\s/, /^grep\s/, /^awk\s/, /^sed\s/,
    /^sort\s/, /^uniq\b/, /^wc\s/, /^head\s/, /^tail\s/,
    /^diff\s/, /^find\s/, /^xargs\b/, /^dd\s/, /^mount\b/,
    /^uname\b/, /^hostname\b/, /^make\b/, /^gcc\b/, /^g\+\+\b/,
    /^gdb\b/, /^ld\b/, /^nm\b/, /^objdump\b/
  ];
  if (bashPatterns.some(p => p.test(cmd))) return 'bash';

  
  return 'cmd';
}


function getShellExecutable(shellType) {
  switch (shellType) {
    case 'powershell':
      return { executable: 'powershell.exe', args: ['-NoProfile', '-Command'] };
    case 'bash':
      
      const gitBash = 'C:\\Program Files\\Git\\bin\\bash.exe';
      return { executable: gitBash, args: ['-c'] };
    case 'wsl':
      return { executable: 'wsl.exe', args: ['--'] };
    case 'cmd':
    default:
      return { executable: 'cmd.exe', args: ['/c'] };
  }
}






function analyzePhpCode(code) {
  if (!code || typeof code !== 'string') return {};

  const result = {
    functions: [],
    statements: [],
    controlStructures: [],
    objectCalls: [],
    variables: [],
    constants: [],
  };

  
  const funcPattern = /function\s+(\w+)\s*\(([^)]*)\)\s*(?::\s*(\w+))?\s*\{/g;
  let match;
  while ((match = funcPattern.exec(code)) !== null) {
    result.functions.push({
      name: match[1],
      params: match[2].trim(),
      returnType: match[3] || null,
      position: match.index
    });
  }

  
  const callPattern = /\b([a-zA-Z_]\w*)\s*\(/g;
  const funcNames = new Set(result.functions.map(f => f.name));
  while ((match = callPattern.exec(code)) !== null) {
    const fname = match[1];
    
    if (!['if', 'else', 'elseif', 'while', 'for', 'foreach', 'switch',
      'catch', 'function', 'class', 'return', 'echo', 'print',
      'include', 'require', 'include_once', 'require_once',
      'throw', 'new', 'instanceof', 'typeof', 'isset', 'empty',
      'unset', 'array', 'list', 'match', 'fn', 'declare'].includes(fname)) {
      if (!funcNames.has(fname)) { 
        result.functions.push({ name: fname, type: 'call', position: match.index });
      }
    }
  }

  
  const stmtKeywords = ['echo', 'print', 'return', 'include', 'require',
    'include_once', 'require_once', 'throw', 'yield', 'yield from',
    'match', 'declare', 'global', 'static'];
  const stmtPattern = new RegExp(`\\b(${stmtKeywords.join('|')})\\b`, 'g');
  while ((match = stmtPattern.exec(code)) !== null) {
    result.statements.push({ keyword: match[1], position: match.index });
  }

  
  const ctrlKeywords = ['if', 'else', 'elseif', 'while', 'for', 'foreach',
    'switch', 'case', 'default', 'break', 'continue', 'return',
    'try', 'catch', 'finally', 'throw', 'goto', 'do',
    'enddeclare', 'endswitch', 'endfor', 'endforeach', 'endif', 'endwhile'];
  const ctrlPattern = new RegExp(`\\b(${ctrlKeywords.join('|')})\\b`, 'g');
  while ((match = ctrlPattern.exec(code)) !== null) {
    result.controlStructures.push({ keyword: match[1], position: match.index });
  }

  
  const objCallPattern = /->(\w+)\s*\(/g;
  while ((match = objCallPattern.exec(code)) !== null) {
    result.objectCalls.push({ method: match[1], type: 'instance', position: match.index });
  }
  const staticCallPattern = /::(\w+)\s*\(/g;
  while ((match = staticCallPattern.exec(code)) !== null) {
    result.objectCalls.push({ method: match[1], type: 'static', position: match.index });
  }

  
  const varPattern = /\$([a-zA-Z_]\w*)/g;
  const seenVars = new Set();
  while ((match = varPattern.exec(code)) !== null) {
    if (!seenVars.has(match[1])) {
      seenVars.add(match[1]);
      result.variables.push({ name: match[1], position: match.index });
    }
  }

  
  const definePattern = /define\s*\(\s*['"](\w+)['"]\s*,/g;
  while ((match = definePattern.exec(code)) !== null) {
    result.constants.push({ name: match[1], type: 'define', position: match.index });
  }
  const constPattern = /\bconst\s+([A-Z_][A-Z0-9_]*)\s*=/g;
  while ((match = constPattern.exec(code)) !== null) {
    result.constants.push({ name: match[1], type: 'const', position: match.index });
  }

  return result;
}






function classifyCommand(command) {
  if (!command || typeof command !== 'string') {
    return { categories: [], primaryCategory: null, shell: 'cmd', isServerCmd: false };
  }

  const cmd = command.trim();
  const matchedCategories = [];

  
  for (const cat of COMMAND_CATEGORIES) {
    if (cat.patterns.length === 1 && cat.patterns[0].toString() === '/.*/') continue; 
    if (cat.patterns.some(p => p.test(cmd))) {
      matchedCategories.push(cat);
    }
  }

  
  if (matchedCategories.length === 0) {
    matchedCategories.push(COMMAND_CATEGORIES.find(c => c.id === 1)); 
  }

  
  matchedCategories.sort((a, b) => {
    
    if (a.group === 'operators' && b.group !== 'operators') return 1;
    if (b.group === 'operators' && a.group !== 'operators') return -1;
    return a.id - b.id;
  });

  const primary = matchedCategories[0];
  const shell = detectShell(cmd);

  
  let isServerCmd = false;
  let serverInfo = null;

  for (const cat of matchedCategories) {
    if (cat.isServerCmd && cat.serverPattern) {
      const match = cmd.match(cat.serverPattern);
      if (match) {
        isServerCmd = true;
        serverInfo = {
          name: cat.serverName || `server-${cat.id}`,
          port: cat.portGroup ? match[cat.portGroup] : (cat.defaultPort || 4000),
          category: cat.nameEn
        };
        break;
      }
    }
  }

  return {
    categories: matchedCategories.map(c => ({
      id: c.id,
      nameAr: c.nameAr,
      nameEn: c.nameEn,
      group: c.group
    })),
    primaryCategory: {
      id: primary.id,
      nameAr: primary.nameAr,
      nameEn: primary.nameEn,
      group: primary.group
    },
    shell,
    shellExecutable: getShellExecutable(shell),
    isServerCmd,
    serverInfo
  };
}


function getAllCategories() {
  return COMMAND_CATEGORIES
    .filter(c => c.patterns.length > 1 || c.patterns[0].toString() !== '/.*/') 
    .map(c => ({
      id: c.id,
      nameAr: c.nameAr,
      nameEn: c.nameEn,
      group: c.group
    }));
}


function getCategoriesByGroup(group) {
  return COMMAND_CATEGORIES
    .filter(c => c.group === group)
    .map(c => ({
      id: c.id,
      nameAr: c.nameAr,
      nameEn: c.nameEn
    }));
}


function getGroups() {
  const groups = {};
  for (const cat of COMMAND_CATEGORIES) {
    if (cat.patterns.length === 1 && cat.patterns[0].toString() === '/.*/') continue;
    if (!groups[cat.group]) {
      groups[cat.group] = { name: cat.group, count: 0, categories: [] };
    }
    groups[cat.group].count++;
    groups[cat.group].categories.push({ id: cat.id, nameAr: cat.nameAr, nameEn: cat.nameEn });
  }
  return Object.values(groups);
}




module.exports = {
  COMMAND_CATEGORIES,
  classifyCommand,
  detectShell,
  getShellExecutable,
  analyzePhpCode,
  getAllCategories,
  getCategoriesByGroup,
  getGroups,
};
