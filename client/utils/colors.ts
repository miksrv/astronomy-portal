import { ApiModel } from '@/api'

export const colors = {
    air: ['#8dbdef', '#9bc4f5'], // Air
    blue: ['#2c7eec', '#468de8'], // Blue
    brown: ['#795548', '#8d6e63'], // Brown
    cyan: ['#00bcd4', '#4dd0e1'], // Cyan
    green: ['#4caf50', '#66bb6a'], // Green
    grey: ['#607d8b', '#78909c'], // Grey
    lightblue: ['#2196f3', '#42a5f5'], // Light Blue
    lime: ['#cddc39', '#d4e157'], // Lime
    magenta: ['#c2185b', '#db3c7f'], // Magenta
    navy: ['#283593', '#3f51b5'], // Navy
    olive: ['#8c9e35', '#a3b236'], // Olive
    orange: ['#ff5722', '#ff7043'], // Orange
    pink: ['#e91e63', '#ff5b85'], // Pink
    purple: ['#7d2ae8', '#9146ff'], // Purple
    red: ['#e53935', '#f25755'], // Red
    teal: ['#009688', '#26a69a'], // Teal
    violet: ['#8c1fc9', '#a23de3'], // Violet
    yellow: ['#ffeb3b', '#fff176'] // Yellow
}

export const getFilterColorType = (filter?: ApiModel.FilterTypes): keyof typeof colors | undefined => {
    switch (filter) {
        case 'L':
            return 'grey'
        case 'R':
            return 'red'
        case 'G':
            return 'green'
        case 'B':
            return 'blue'
        case 'H':
            return 'teal'
        case 'O':
            return 'cyan'
        case 'S':
            return 'magenta'
        case 'N':
            return 'air'
        case undefined:
        default:
            return undefined
    }
}

export const getSensorColorType = (sensor?: keyof ApiModel.Weather): keyof typeof colors => {
    switch (sensor) {
        case 'temperature':
            return 'red'
        case 'feelsLike':
            return 'orange'
        case 'pressure':
            return 'purple'
        case 'humidity':
            return 'cyan'
        case 'dewPoint':
            return 'lightblue'
        case 'visibility':
            return 'air'
        case 'uvIndex':
            return 'violet'
        case 'solEnergy':
            return 'yellow'
        case 'solRadiation':
            return 'lime'
        case 'clouds':
            return 'navy'
        case 'precipitation':
            return 'blue'
        case 'windSpeed':
            return 'green'
        case 'windGust':
            return 'teal'
        case 'windDeg':
            return 'olive'
        case undefined:
        case 'date':
        case 'lastUpdated':
        case 'isStale':
        case 'weatherId':
        case 'temperatureMin':
        case 'temperatureMax':
        case 'windSpeedMax':
        case 'precipitationHours':
        default:
            return 'grey'
    }
}

export const getSensorColor = (sensor?: keyof ApiModel.Weather): string[] => {
    const sensorColor = getSensorColorType(sensor)

    return colors[sensorColor]
}

export const getFilterColor = (filter?: ApiModel.FilterTypes): string | undefined => {
    const filterColor = getFilterColorType(filter)

    if (filterColor) {
        return colors[filterColor][0]
    }

    return undefined
}
