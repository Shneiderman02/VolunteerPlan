# Веб-версия VolunteerPlan

Веб-версия использует тот же серверный код и SQLite. Координатор и волонтёры работают через один HTTPS-адрес и одну базу на сервере.

## Развёртывание на PythonAnywhere

1. Создайте веб-приложение в разделе **Web**, выберите **Manual configuration** и Python 3.12 или новее.
2. В консоли Bash загрузите проект и создайте первого координатора:
   ```sh
   git clone https://github.com/Shneiderman02/VolunteerPlan.git ~/VolunteerPlan
   cd ~/VolunteerPlan
   python3.12 -B hosted.py init ~/volunteerplan-data/volunteerplan.sqlite3
   ```
   Если переносите существующую базу, остановите локальное приложение и загрузите копию базы в этот каталог перед запуском команды. При наличии координатора команда сохранит существующую учётную запись.
3. Откройте **WSGI configuration file** в разделе **Web** и укажите фактический адрес, присвоенный сайту:
   ```python
   from pathlib import Path
   import sys

   home = Path.home()
   sys.path.insert(0, str(home / "VolunteerPlan"))

   from hosted import create_application

   application = create_application(
       origin="https://USERNAME.pythonanywhere.com",
       database=home / "volunteerplan-data" / "volunteerplan.sqlite3",
       time_zone="Europe/Moscow",
       client_ip_header="HTTP_X_REAL_IP",
   )
   ```
4. Включите **Force HTTPS**, нажмите **Reload** и войдите в VolunteerPlan под аккаунтом координатора. Волонтёры используют тот же HTTPS-адрес.

Для базы SQLite используйте один веб-воркер. Файл базы хранится в `~/volunteerplan-data`, вне каталога Git. Для обновления кода выполните `git pull --ff-only` в каталоге `~/VolunteerPlan` и перезагрузите веб-приложение.

Первый аккаунт создаётся в консоли хостинга. Пароль вводится скрыто. Сайт принимает операции изменения данных со своего HTTPS-адреса, передаёт сессионную cookie только по HTTPS и ограничивает частые неудачные попытки входа.

