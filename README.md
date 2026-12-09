# Game
Adventure Knight 
Game of  Nguyen Trong Van Viet and Doan Tuan Anh
Using SFML for C++ visual implementation

## Chạy trong VS Code

Mở thư mục Knighty chứa `CMakeLists.txt` và cài hai extension Microsoft
**CMake Tools** (`ms-vscode.cmake-tools`) và **C/C++** (`ms-vscode.cpptools`).

Trên macOS, cài Xcode Command Line Tools nếu chưa có, sau đó dùng Homebrew
để cài CMake và SFML 2.

```sh
brew install cmake sfml@2
```

1. Mở Command Palette và chạy **CMake: Select Configure Preset**. Chọn
   **macOS Apple Clang**. Preset này dùng
   `/usr/bin/clang++` và lưu bản build trong `out/build/macos-clang`.
2. Chạy **CMake: Configure**. Nếu VS Code yêu cầu build preset, chọn preset
   cùng tên với configure preset.
3. Chạy **CMake: Run Without Debugging** và chọn target `Game` nếu được hỏi.
   Để debug bằng F5, chọn cấu hình **Knighty (macOS)**.

Nếu VS Code báo không tìm thấy CMake dù Homebrew đã cài, trên Mac Apple Silicon
đặt **CMake: Cmake Path** trong User Settings thành `/opt/homebrew/bin/cmake`.

Trên macOS cũng có thể build và chạy từ Terminal ở thư mục repo.

```sh
cmake --preset macos-clang
cmake --build --preset macos-clang --parallel
./out/build/macos-clang/Game
```

## Knighty co-op trên web

[Chơi Knighty Co-op](https://knighty-party.kh-ng-gian-l-7960.chatgpt.site)

Bản thử nghiệm cho 2–4 người giữ các bản đồ Sảnh và Rừng của repo, sprite
Knight, quái và boss Zulan. Các thành viên dùng cùng nhân vật Knight với
màu nhận diện riêng. Bản này có di chuyển và đánh kiếm đồng bộ, đạn của
quái, máu, thắng và thua. Cơ chế trang bị và kỹ năng của bản desktop cần
được chuyển riêng nếu mở rộng bản thử nghiệm.

Để thử trên máy với Node.js 20 trở lên, chạy từ thư mục repo.

```sh
npm --prefix web ci
npm --prefix web run prepare-world
npm --prefix web test
npm --prefix web start
```

Mở `http://127.0.0.1:4173` ở hai tab. Tạo phòng ở tab đầu, mở link mời
hoặc nhập mã phòng ở tab thứ hai, rồi chọn **Vào rừng** ở tab chủ phòng.
Dùng **WASD** hoặc phím mũi tên để di chuyển, **Space** hoặc chuột để đánh,
và **E** ở lối đi phát sáng để qua khu vực kế bên.
Server local chạy trận qua WebSocket, mô phỏng 25 tick/giây và gửi trạng thái
khoảng 16–17 lần/giây. Trình duyệt dự đoán chuyển động của Knight đang điều
khiển rồi đối chiếu với xác nhận của server. Sát thương do server quyết định.
Bản ChatGPT Sites hiện dùng cơ chế HTTP của bản thử trước.

Để mở trên các thiết bị cùng mạng Wi-Fi, chạy server với
`HOST=0.0.0.0 npm --prefix web start`. Các thiết bị mở
`http://<IP-LAN-của-Mac>:4173` và nhập cùng mã phòng. Mã phòng local tồn tại
trong RAM trong lúc server chạy.

Khi server đang chạy, có thể đo phản hồi của phòng bốn người bằng
`npm --prefix web run test:realtime`. Lệnh này mở bốn kết nối mô phỏng,
đo thời gian từ thao tác tới trạng thái xác nhận và kiểm tra sát thương
được gửi tới cả phòng.

Thư mục `web/` tách riêng với bản CMake. Lệnh `prepare-world` đọc dữ liệu
Tiled và sao chép các tài nguyên cần dùng từ `Media/`.
