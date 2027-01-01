<?php

namespace App\Controllers;

use App\Enums\Permission;
use App\Libraries\ListCache;
use App\Libraries\LocaleLibrary;
use App\Libraries\SessionLibrary;
use App\Libraries\AstrometrySolver;
use App\Libraries\PhotoUploadLibrary;
use App\Models\PhotosAstrometryModel;
use App\Models\PhotosModel;
use App\Models\PhotosCategoryModel;
use App\Models\PhotosObjectModel;
use App\Models\PhotosEquipmentsModel;
use App\Models\PhotosFiltersModel;
use CodeIgniter\HTTP\ResponseInterface;
use Exception;

// TODO: Добавить проверку на существование categories, objects, equipment и filters при создании и редактировании
class Photos extends BaseApiController
{
    private SessionLibrary $session;

    public function __construct()
    {
        LocaleLibrary::init();

        $this->session = new SessionLibrary();
    }

    /**
     * Retrieves a list of photos and their related filters with statistics (frames, exposure).
     *
     * @return ResponseInterface Returns a response containing the photo list with filter statistics.
     */
    public function list(): ResponseInterface
    {
        helper('filters');

        $locale = $this->request->getLocale();
        $limit  = $this->request->getGet('limit', FILTER_VALIDATE_INT, ['options' => ['min_range' => 1]]);
        $order  = $this->request->getGet('order', FILTER_SANITIZE_FULL_SPECIAL_CHARS, FILTER_FLAG_STRIP_LOW | FILTER_FLAG_STRIP_HIGH);
        $object = $this->request->getGet('object', FILTER_SANITIZE_FULL_SPECIAL_CHARS, FILTER_FLAG_STRIP_LOW | FILTER_FLAG_STRIP_HIGH);

        try {
            // Same 5-minute cache as the objects list (the gallery page is rendered for
            // every guest); a random sample is a different answer each time, so it is
            // not cached. Dropped together with `objects_list_*` on every photo write.
            $cache     = \Config\Services::cache();
            $cacheable = $order !== 'rand';
            $cacheKey  = 'photos_list_' . hash('sha256', implode('|', [$locale, (string) $object, (string) $limit, (string) $order]));

            if ($cacheable && ($cached = $cache->get($cacheKey)) !== null) {
                return $this->respond($cached);
            }

            // Fetch data from models
            $photosModel  = new PhotosModel();
            $filtersModel = new PhotosFiltersModel();

            $photosData  = $object
                ? $photosModel->getPhotosListByObjects($object, $locale, $limit, $order)
                : $photosModel->getPhotosList($locale, null, $limit, $order);

            $photoIds    = array_column($photosData, 'id');
            $filtersData = empty($photoIds) ? [] : $filtersModel->whereIn('photo_id', $photoIds)->findAll();

            // Prepare photos with filters and statistics
            $result  = preparePhotoDataWithFilters($photosData, $filtersData);
            $payload = [
                'count' => count($result),
                'items' => $result,
            ];

            if ($cacheable) {
                $cache->save($cacheKey, $payload, 300);
            }

            return $this->respond($payload);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError(lang('General.serverError'));
        }
    }

    /**
     * The plate-solved photos as frames on the sky: where each picture sits and how it is
     * turned (the linear part of its WCS), for the star map's "our photos on the sky" layer.
     * Public; cached like the photo list and dropped with it on every photo write and on a
     * finished solve.
     */
    public function footprints(): ResponseInterface
    {
        try {
            $cache    = \Config\Services::cache();
            $cacheKey = PhotosAstrometryModel::FOOTPRINTS_CACHE_KEY;

            if (($cached = $cache->get($cacheKey)) !== null) {
                return $this->respond($cached);
            }

            $items   = (new PhotosAstrometryModel())->getFootprints();
            $payload = [
                'count' => count($items),
                'items' => $items,
            ];

            $cache->save($cacheKey, $payload, 300);

            return $this->respond($payload);
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError(lang('General.serverError'));
        }
    }

    /**
     * Counts one view of a photo. Called by the photo page from the browser once it
     * is open, so server renders and crawlers (which fetch the item many times a day)
     * no longer inflate the counter, and a GET stays free of writes.
     *
     * @param string|null $id The photo ID.
     * @return ResponseInterface 204 whether or not the photo exists (nothing to learn from it).
     */
    public function view($id = null): ResponseInterface
    {
        if (is_string($id) && $id !== '') {
            (new PhotosModel())->incrementViews($id);
        }

        return $this->response->setStatusCode(204);
    }

    /**
     * Retrieves a photo item by name and date (optional).
     * If there are more than 2 photos with the same object (name) and no date is used,
     * this function will return the newest photo.
     *
     * @param null $id The ID of the photo.
     * @param null $date The date of the photo.
     * @return ResponseInterface Returns a response containing the photo item.
     */
    public function show($id = null, $date = null): ResponseInterface
    {
        helper('filters');

        try {
            $locale = $this->request->getLocale();

            $photosModel  = new PhotosModel();
            $filtersModel = new PhotosFiltersModel();
            $photosData   = $photosModel->getPhotosList($locale, $id);
            $filtersData  = $filtersModel->where('photo_id', $id)->findAll();

            // Prepare photos with filters and statistics
            $result = preparePhotoDataWithFilters($photosData, $filtersData);

            if ($photosData) {
                return $this->respond($result[0]);
            }

            return $this->respondNotFound();
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError(lang('General.serverError'));
        }
    }

    /**
     * Creates a new photo item.
     * First, uses the photo upload function, which returns the data of the uploaded image.
     *
     * @return ResponseInterface Returns a response indicating the creation status.
     */
    public function create(): ResponseInterface
    {
        return $this->save();
    }

    /**
     * Updates an existing photo item.
     * If the list of objects or the date changes when saving the photo,
     * the directory and files need to be renamed or the change should be prohibited during editing.
     *
     * @param null $id The ID of the photo.
     * @return ResponseInterface Returns a response indicating the update status.
     */
    public function update($id = null): ResponseInterface
    {
        return $this->save($id);
    }

    /**
     * Uploads a new photo, creates a thumbnail, and returns the data of the uploaded photo.
     * If the extension of the old file differs from the extension of the new one, the old photo is not deleted.
     *
     * @param null $id The ID of the photo.
     * @return ResponseInterface Returns a response indicating the upload status.
     */
    public function upload($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized(lang('App.accessDenied'));
        }

        if (!$this->session->can(Permission::PHOTOS_MANAGE)) {
            return $this->respondForbidden(lang('App.accessDenied'));
        }

        $fileUpload = $this->request->getFile('file');

        if (!$fileUpload || !$fileUpload->isValid()) {
            return $this->respondError(lang('General.fileUploadFailed'), 400);
        }

        $allowedMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
        if (!in_array($fileUpload->getMimeType(), $allowedMimes, true)) {
            return $this->respondError(lang('General.invalidFileType'), 400);
        }

        $photoUploadLibrary = new PhotoUploadLibrary();
        $photosObjectModel  = new PhotosObjectModel();
        $photosModel  = new PhotosModel();
        $photoData    = $photosModel->find($id);
        $photoObjects = $photosObjectModel->where('photo_id', $id)->findAll();

        if (!$photoData || !$photoObjects) {
            return $this->respondNotFound(lang('Photos.invalidPhotoId'));
        }

        $photo = new \App\Entities\PhotoEntity();
        $objectsIds = array_map(fn($object) => $object->object_id, $photoObjects);

        try {
            $uploadResult = $photoUploadLibrary->handleFileUpload(
                $fileUpload,
                $objectsIds,
                $photoData->date
            );

            $photo->fill($uploadResult);
            $photo->id = $id;

            if (!$photosModel->update($id, $photo)) {
                $photoUploadLibrary->handleFileDelete($uploadResult['dir_name'], $uploadResult['file_name'] . '.' . $uploadResult['file_ext']);

                return $this->respondServerError(lang('General.couldNotSaveData'));
            }

            // The old files go only once the photo points at the new ones, and from the directory
            // they were stored in: the photo's objects may have changed since
            if ($photoData->dirName && $photoData->fileName && $photoData->fileExt) {
                $photoUploadLibrary->handleFileDelete($photoData->dirName, $photoData->fileName . '.' . $photoData->fileExt);
            }

            // A new picture: its plate solve starts over (the old solution describes the old pixels);
            // the photo page's editor view drives it. A queue hiccup must not fail the upload itself
            try {
                (new PhotosAstrometryModel())->enqueue($id, true);
            } catch (\Throwable $e) {
                log_message('error', 'Astrometry enqueue failed for photo ' . $id . ': ' . $e->getMessage());
            }

            // The catalog shows each object's newest photo as its cover
            ListCache::forgetPhotos();

            return $this->respondCreated($photo);
        } catch (\Exception $e) {
            log_message('error', $e->getMessage());
            return $this->respondServerError(lang('General.couldNotSaveData'));
        }
    }

    /**
     * The plate solve of a photo: where it looks on the sky, its scale and rotation, the WCS
     * and the catalogue objects found (see PhotosAstrometryModel). Public, like the photo.
     *
     * @param null $id The ID of the photo.
     */
    public function astrometry($id = null): ResponseInterface
    {
        // A deleted photo's solve is gone with it
        $solution = (new PhotosModel())->find($id) ? (new PhotosAstrometryModel())->find($id) : null;

        if (!$solution) {
            return $this->respondNotFound(lang('Photos.astrometryNotFound'));
        }

        return $this->respond($solution);
    }

    /**
     * Advances the plate solve of a photo by one step and returns its state: starts one when
     * the photo has none, otherwise moves the running one along. A finished solve is returned
     * as is unless `restart` is sent: a late poll from another tab or a retried request must
     * not re-upload the picture and throw a good solution back to `pending`. The editor's
     * browser calls this every few seconds after an upload until the status is final, so no
     * background worker is needed. See AstrometrySolver.
     *
     * @param null $id The ID of the photo.
     */
    public function solve($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized(lang('App.accessDenied'));
        }

        if (!$this->session->can(Permission::PHOTOS_MANAGE)) {
            return $this->respondForbidden(lang('App.accessDenied'));
        }

        if (!(new PhotosModel())->find($id)) {
            return $this->respondNotFound(lang('Photos.invalidPhotoId'));
        }

        if (!\App\Libraries\AstrometryClient::isConfigured()) {
            return $this->respondError(lang('Photos.astrometryNotConfigured'), 503);
        }

        $astrometryModel = new PhotosAstrometryModel();
        $row             = $astrometryModel->find($id);

        $restart = filter_var($this->request->getVar('restart'), FILTER_VALIDATE_BOOLEAN);

        if (!$row || (!AstrometrySolver::isInProgress($row) && $restart)) {
            $astrometryModel->enqueue($id);
            $row = $astrometryModel->find($id);
        } elseif (!AstrometrySolver::isInProgress($row)) {
            return $this->respond($row);
        }

        $row = AstrometrySolver::fromConfig()->step($row);

        return $this->respond($row);
    }

    /**
     * Soft deletes a photo item.
     *
     * @param null $id The ID of the photo.
     * @return ResponseInterface Returns a response indicating the deletion status.
     */
    public function delete($id = null): ResponseInterface
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized(lang('App.accessDenied'));
        }

        if (!$this->session->can(Permission::PHOTOS_MANAGE)) {
            return $this->respondForbidden(lang('App.accessDenied'));
        }

        try {
            $photoModel = new PhotosModel();
            $photoData  = $photoModel->find($id);

            if ($photoData) {
                $photoModel->delete($id);
                ListCache::forgetPhotos();

                return $this->respondDeleted($photoData);
            }

            return $this->respondNotFound();
        } catch (Exception $e) {
            log_message('error', '{exception}', ['exception' => $e]);

            return $this->respondServerError();
        }
    }

    /**
     * Saves a photo item. This method is used for both creating and updating photo items.
     *
     * @param null $id The ID of the photo.
     * @return ResponseInterface Returns a response indicating the save status.
     */
    protected function save($id = null)
    {
        if (!$this->session->isAuth) {
            return $this->respondUnauthorized(lang('App.accessDenied'));
        }

        if (!$this->session->can(Permission::PHOTOS_MANAGE)) {
            return $this->respondForbidden(lang('App.accessDenied'));
        }

        // Get the uploaded file and post data
        $input = $this->request->getJSON(true);

        // Set validation rules
        $rules = [
            'date'       => 'required|valid_date[Y-m-d]',
            'categories' => 'required',
            'objects'    => 'required',
            'equipments' => 'required',
            'filters'    => 'required'
        ];

        // Validate input data
        $this->validator = \Config\Services::validation()->setRules($rules);
        if (!$this->validator->run($input)) {
            return $this->respondValidationErrors($this->validator->getErrors());
        }

        // Validate the decoded fields (ensure arrays)
        if (!is_array($input['categories']) || !is_array($input['objects']) ||
            !is_array($input['equipments']) || !is_array($input['filters'])) {
            return $this->respondError(lang('General.invalidDataFormat'), 400);
        }

        // Insert into database
        try {
            $photosModel = new PhotosModel();

            // The photo and its relations together: a failed insert must not leave it without
            // the categories, objects, equipment and filters it had
            $db = \Config\Database::connect();
            $db->transException(true)->transStart();

            // Сохраняем фотографию
            $photo = new \App\Entities\PhotoEntity();
            $photo->id   = $id ?? uniqid();
            $photo->date = $input['date'];

            if (!$id) {
                $photosModel->insert($photo);
            } else {
                $photosModel->update($id, $photo);
            }

            // Сохраняем категории
            if (!empty($input['categories'])) {
                $photosCategoryModel = new PhotosCategoryModel();
                $photosCategoryModel->where('photo_id', $photo->id)->delete();

                foreach ($input['categories'] as $categoryId) {
                    $photosCategoryModel->insert([
                        'photo_id'    => $photo->id,
                        'category_id' => $categoryId,
                    ]);
                }
            }

            // Сохраняем объекты
            if (!empty($input['objects'])) {
                $photosObjectModel = new PhotosObjectModel();
                $photosObjectModel->where('photo_id', $photo->id)->delete();

                foreach ($input['objects'] as $objectId) {
                    $photosObjectModel->insert([
                        'photo_id'  => $photo->id,
                        'object_id' => $objectId,
                    ]);
                }
            }

            // Сохраняем оборудование
            if (!empty($input['equipments'])) {
                $photosEquipmentsModel = new PhotosEquipmentsModel();
                $photosEquipmentsModel->where('photo_id', $photo->id)->delete();

                foreach ($input['equipments'] as $equipmentId) {
                    $photosEquipmentsModel->insert([
                        'photo_id'     => $photo->id,
                        'equipment_id' => $equipmentId,
                    ]);
                }
            }

            // Сохраняем фильтры
            if (!empty($input['filters'])) {
                $photosFiltersModel = new PhotosFiltersModel();
                $photosFiltersModel->where('photo_id', $photo->id)->delete();

                foreach ($input['filters'] as $filterType => $filterData) {
                    if (empty($filterData['exposure']) || empty($filterData['frames'])) {
                        continue;
                    }

                    $photosFiltersModel->insert([
                        'photo_id'      => $photo->id,
                        'filter'        => $filterType,
                        'exposure_time' => $filterData['exposure'] * 60,
                        'frames_count'  => $filterData['frames']
                    ]);
                }
            }

            $db->transComplete();

            ListCache::forgetPhotos();

            $isUpdate = !empty($id);
            return $isUpdate ? $this->respondUpdated($photo) : $this->respondCreated($photo);
        } catch (\Exception $e) {
            log_message('error', $e->getMessage());
            return $this->respondServerError(lang('General.couldNotSaveData'));
        }
    }
}
