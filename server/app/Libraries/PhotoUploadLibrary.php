<?php

namespace App\Libraries;

use CodeIgniter\Files\File;
use CodeIgniter\I18n\Time;
use Config\Services;

class PhotoUploadLibrary {

    /**
     * Загружает файл, создает директорию и генерирует уникальное имя файла.
     *
     * @param File $file
     * @param array $objects
     * @param string $date
     * @return array
     */
    public function handleFileUpload(File $file, array $objects, string $date): array
    {
        // Генерация шаблона имени файла
        $directoryName = $this->generateDirectoryName($objects);
        $directoryPath = UPLOAD_PHOTOS . $directoryName;

        // Создание директории, если её нет
        if (!is_dir($directoryPath)) {
            mkdir($directoryPath, 0755, true);
        }

        // Генерация имени файла с датой
        $baseFileName  = $directoryName . '-' . (new Time($date))->format('d.m.Y');
        $fileExtension = $file->getExtension();
        $fileName      = $baseFileName . '.' . $fileExtension;

        // Проверка, существует ли файл и рекурсивное добавление индекса
        $counter = 1;
        $finalFileName = $fileName;
        while (file_exists($directoryPath . '/' . $finalFileName)) {
            $finalFileName = $baseFileName . '-' . $counter++ . '.' . $fileExtension;
        }

        // Перемещение файла в нужную директорию
        $file->move($directoryPath, $finalFileName);

        // Получение пути к файлу
        $filePath = $directoryPath . '/' . $finalFileName;

        // Получение размера и свойств изображения
        [$width, $height] = getimagesize($filePath);

        // Генерация превью изображений
        $previewFiles = $this->createImagePreviews($filePath, $directoryPath);

        // Получаем имя файла и его расширение
        $fileName      = pathinfo($filePath, PATHINFO_FILENAME);
        $fileExtension = pathinfo($filePath, PATHINFO_EXTENSION);

        return [
            'dir_name'     => $directoryName,
            'file_name'    => $fileName,
            'file_ext'     => $fileExtension,
            'file_size'    => $file->getSize(),
            'file_path'    => $filePath,
            'image_width'  => $width,
            'image_height' => $height,
            'previews'     => $previewFiles, // Добавляем превью
        ];
    }

    /**
     * Deletes a photo's file and its previews.
     *
     * @param string $directoryName The photo's stored `dir_name`
     */
    public function handleFileDelete(string $directoryName, string $fileFullName): bool
    {
        $directoryPath = UPLOAD_PHOTOS . $directoryName;
        $filePath = $directoryPath . '/' . $fileFullName;

        if (!file_exists($filePath)) {
            return false;
        }

        // Get the file name and extension
        $fileName = pathinfo($directoryPath . '/' . $fileFullName, PATHINFO_FILENAME);
        $fileExtension = pathinfo($directoryPath . '/' . $fileFullName, PATHINFO_EXTENSION);

        // Define the preview file names
        $previewFiles = [
            $directoryPath . '/' . $fileName . '_small.' . $fileExtension,
            $directoryPath . '/' . $fileName . '_thumb.' . $fileExtension,
            $directoryPath . '/' . $fileName . '_medium.' . $fileExtension,
            $directoryPath . '/' . $fileName . '_large.' . $fileExtension,
        ];

        // Delete the main file
        $deleted = unlink($filePath);

        // Delete the preview files
        foreach ($previewFiles as $previewFile) {
            if (file_exists($previewFile)) {
                $deleted = $deleted && unlink($previewFile);
            }
        }

        return $deleted;
    }

    /**
     * Создает несколько превью изображений с разными размерами.
     *
     * @param string $filePath Путь к файлу
     * @param string $uploadPath Путь для сохранения изображений
     * @return array Список созданных файлов
     */
    private function createImagePreviews(string $filePath, string $uploadPath): array
    {
        // Получаем имя файла и его расширение
        $fileName      = pathinfo($filePath, PATHINFO_FILENAME);
        $fileExtension = pathinfo($filePath, PATHINFO_EXTENSION);

        // Список для хранения путей к сохраненным превью
        $previewFiles = [];

        // Создаем экземпляр сервиса обработки изображений
        $image = Services::image('gd');

        // Маленькое изображение 160x36 (сначала уменьшаем, потом обрезаем)
        $smallFileName = $fileName . '_small.' . $fileExtension;
        $smallImagePath = $uploadPath . '/' . $smallFileName;
        $image->withFile($filePath)
              ->fit(160, 36, 'center')
              ->save($smallImagePath);
        $previewFiles['small'] = $smallFileName;

        // Square thumbnail 160x160 for the objects catalog and the "tonight" cards (48–56 px, retina)
        $thumbFileName = $fileName . '_thumb.' . $fileExtension;
        $thumbImagePath = $uploadPath . '/' . $thumbFileName;
        $image->withFile($filePath)
              ->fit(160, 160, 'center')
              ->save($thumbImagePath);
        $previewFiles['thumb'] = $thumbFileName;

        // Среднее изображение 500x400 (сначала уменьшаем, потом обрезаем)
        $mediumFileName = $fileName . '_medium.' . $fileExtension;
        $mediumImagePath = $uploadPath . '/' . $mediumFileName;
        $image->withFile($filePath)
              ->fit(500, 400, 'center') // Уменьшаем до 500x400, сохраняя пропорции
              ->save($mediumImagePath);
        $previewFiles['medium'] = $mediumFileName;

        // Большое изображение 4096x3423 (сначала уменьшаем, потом обрезаем)
        $largeFileName = $fileName . '_large.' . $fileExtension;
        $largeImagePath = $uploadPath . '/' . $largeFileName;
        $image->withFile($filePath)
              ->resize(4096, 3423, true)
              ->save($largeImagePath);
        $previewFiles['large'] = $largeFileName;

        // Возвращаем массив с путями к превью
        return $previewFiles;
    }

    private function generateDirectoryName(array $objects) {
        return implode('-', str_replace(['.', '/', '\\', '_', '-', ' '], '', $objects));
    }
}
